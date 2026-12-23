import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/format";
import { recordActivity } from "@/lib/actions/activity";
import {
  accountSnapshot,
  categorySnapshot,
  loanPaymentSnapshot,
  transactionSnapshot,
} from "@/lib/activity-snapshots";
import type { PairedDevice } from "@/lib/device-auth";

/**
 * Sync for the offline-first phone app.
 *
 * Pull: every synced row changed since the phone's cursor (by `updatedAt`),
 * plus the ids deleted since (SyncTombstone, filled by DB triggers). The phone
 * upserts rows and deletes tombstoned ids. A small overlap window re-sends
 * rows near the cursor, so a write that committed just after a pull read its
 * rows still arrives next time; upserting the same row twice is harmless.
 *
 * Push: the phone's outbox, as whole-row upserts and deletes with ids the phone
 * made. Each op carries the server `updatedAt` the phone last saw for that row
 * (`baseUpdatedAt`). If the row hasn't changed since, the op applies. If
 * someone else changed it meanwhile, the later change wins, comparing the
 * phone's edit time (corrected for its clock skew) with the server's
 * `updatedAt`. A losing op comes back "stale" and the phone takes the server
 * row on its next pull.
 */

export const SYNC_MODELS = ["Account", "Category", "CategoryHint", "Transaction", "LoanPayment", "CutoffAdvance"] as const;
export type SyncModel = (typeof SYNC_MODELS)[number];

const PULL_OVERLAP_MS = 2 * 60 * 1000;
export const MAX_PUSH_OPS = 500;

// ---------------------------------------------------------------- serialize

/** Decimals as exact strings ("1234.50"), dates as ISO strings. */
function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value instanceof Date) out[key] = value.toISOString();
    else if (value !== null && typeof value === "object" && "toFixed" in value) {
      out[key] = (value as { toFixed: (dp: number) => string }).toFixed(2);
    } else out[key] = value;
  }
  return out;
}

// --------------------------------------------------------------------- pull

export async function pullChanges(since: Date | null) {
  const cursor = new Date();
  const after = since ? new Date(since.getTime() - PULL_OVERLAP_MS) : null;
  const where = after ? { updatedAt: { gt: after } } : {};

  const [accounts, categories, categoryHints, transactions, loanPayments, cutoffAdvances, tombstones] =
    await Promise.all([
      prisma.account.findMany({ where }),
      prisma.category.findMany({ where }),
      prisma.categoryHint.findMany({ where }),
      prisma.transaction.findMany({ where }),
      prisma.loanPayment.findMany({ where }),
      prisma.cutoffAdvance.findMany({ where }),
      // A first sync has nothing to delete.
      after ? prisma.syncTombstone.findMany({ where: { deletedAt: { gt: after } } }) : Promise.resolve([]),
    ]);

  return {
    cursor: cursor.toISOString(),
    full: !since,
    rows: {
      Account: accounts.map(serializeRow),
      Category: categories.map(serializeRow),
      CategoryHint: categoryHints.map(serializeRow),
      Transaction: transactions.map(serializeRow),
      LoanPayment: loanPayments.map(serializeRow),
      CutoffAdvance: cutoffAdvances.map(serializeRow),
    },
    deleted: tombstones.map((t) => ({ model: t.model, id: t.id, deletedAt: t.deletedAt.toISOString() })),
  };
}

// ------------------------------------------------------------ push: schemas

const id = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Bad id");
const money = z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/, "Bad amount");
const positiveMoney = money.refine((v) => Number(v) > 0, "Amount must be more than zero");
/** A calendar day, stored like the web stores it: UTC midnight. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/, "Dates must be YYYY-MM-DD (UTC midnight)")
  .transform((v) => new Date(`${v.slice(0, 10)}T00:00:00Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Bad date");
const timestamp = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
const person = z.enum(["JENNA", "KENNETH", "SHARED"]);
const name = z.string().trim().min(1).max(80);
const note = z.string().trim().max(500).nullable().transform((v) => v || null);

const dataSchemas = {
  Account: z.object({
    name,
    type: z.enum(["BANK", "CASH", "EWALLET"]),
    archived: z.boolean(),
    sortOrder: z.number().int(),
    monthlyTarget: money,
    openingBalance: money,
    lastCheckedAt: timestamp.nullable(),
  }),
  Category: z.object({
    name,
    kind: z.enum(["EXPENSE", "SAVINGS"]),
    monthlyTarget: money,
    firstHalfTarget: money,
    goalTarget: money,
    isCommittedSpend: z.boolean(),
    archived: z.boolean(),
    sortOrder: z.number().int(),
  }),
  CategoryHint: z.object({
    keyword: z.string().trim().toLowerCase().min(1).max(80),
    categoryId: id,
  }),
  Transaction: z.object({
    date: day,
    entryType: z.enum(["INCOME", "EXPENSE", "SAVINGS_DEPOSIT", "SAVINGS_WITHDRAW", "TRANSFER"]),
    amount: positiveMoney,
    person,
    particulars: note,
    accountId: id,
    categoryId: id.nullable(),
    toAccountId: id.nullable(),
    isSalaryIncome: z.boolean(),
    periodOverride: day.nullable(),
    isAdjustment: z.boolean(),
  }),
  LoanPayment: z.object({
    payee: name,
    dueDate: day,
    amount: positiveMoney,
    particulars: note,
    remainingBalance: money.nullable(),
    person,
    paid: z.boolean(),
    sortOrder: z.number().int(),
    accountId: id,
    categoryId: id.nullable(),
    transactionId: id.nullable(),
  }),
  CutoffAdvance: z.object({
    boundary: day,
    startsOn: day,
  }),
} satisfies Record<SyncModel, z.ZodType>;

type RowData = { [M in SyncModel]: z.infer<(typeof dataSchemas)[M]> };

export const pushSchema = z.object({
  /** The phone's clock when it sent this push, to correct each op's changedAt for clock skew. */
  sentAt: z.iso.datetime({ offset: true }),
  ops: z
    .array(
      z.object({
        opId: z.string().min(1).max(100),
        model: z.enum(SYNC_MODELS),
        action: z.enum(["upsert", "delete"]),
        id,
        /** Whole row (minus id and timestamps) for upserts. */
        data: z.record(z.string(), z.unknown()).optional(),
        /** Server updatedAt the phone last saw for this row; null if the phone made the row. */
        baseUpdatedAt: z.iso.datetime({ offset: true }).nullable(),
        /** When the change was made on the phone (phone clock). */
        changedAt: z.iso.datetime({ offset: true }),
      })
    )
    .max(MAX_PUSH_OPS),
});

export type PushOp = z.infer<typeof pushSchema>["ops"][number];

export type PushResult =
  | { opId: string; status: "applied"; updatedAt: string | null }
  /** The server's version won. `row` is the server row now (null = it's deleted): the phone keeps it. */
  | { opId: string; status: "stale"; row: Record<string, unknown> | null }
  /** Invalid: retrying won't help. The phone drops its change and keeps `row` (null = not on the server). */
  | { opId: string; status: "rejected"; error: string; row: Record<string, unknown> | null }
  /** Something went wrong on the server: keep it in the outbox and retry later. */
  | { opId: string; status: "error"; error: string };

class Rejected extends Error {}

// -------------------------------------------------------- push: row access

type AnyRow = { id: string; updatedAt: Date } & Record<string, unknown>;

/** Prisma delegates share a shape but not a type; this keeps the generic
 * read/write paths below in one place. */
function delegate(model: SyncModel) {
  const map = {
    Account: prisma.account,
    Category: prisma.category,
    CategoryHint: prisma.categoryHint,
    Transaction: prisma.transaction,
    LoanPayment: prisma.loanPayment,
    CutoffAdvance: prisma.cutoffAdvance,
  };
  return map[model] as unknown as {
    findUnique(args: { where: { id: string } }): Promise<AnyRow | null>;
    create(args: { data: Record<string, unknown> }): Promise<AnyRow>;
    update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<AnyRow>;
  };
}

// ------------------------------------------------------ push: rule checks

/** The same cross-field rules the web forms enforce, so a phone can't save a
 * transaction the web wouldn't. Also normalizes like the web does. */
async function checkTransaction(data: RowData["Transaction"]): Promise<RowData["Transaction"]> {
  const account = await prisma.account.findUnique({ where: { id: data.accountId } });
  if (!account) throw new Rejected("That account doesn't exist.");

  if (data.entryType === "TRANSFER") {
    if (!data.toAccountId) throw new Rejected("A transfer needs a destination account.");
    if (data.toAccountId === data.accountId) throw new Rejected("Transfer to a different account.");
    const to = await prisma.account.findUnique({ where: { id: data.toAccountId } });
    if (!to) throw new Rejected("The destination account doesn't exist.");
  }

  const isSavings = data.entryType === "SAVINGS_DEPOSIT" || data.entryType === "SAVINGS_WITHDRAW";
  const categoryId = data.entryType === "TRANSFER" || data.entryType === "INCOME" ? null : data.categoryId;
  if (isSavings && !categoryId) throw new Rejected("Pick a savings fund.");
  if (categoryId) {
    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) throw new Rejected("That category doesn't exist.");
    if (category.kind !== (isSavings ? "SAVINGS" : "EXPENSE")) {
      throw new Rejected(`"${category.name}" is the wrong kind of category for this entry.`);
    }
  }

  return {
    ...data,
    categoryId,
    toAccountId: data.entryType === "TRANSFER" ? data.toAccountId : null,
    isSalaryIncome: data.entryType === "INCOME" ? data.isSalaryIncome : false,
  };
}

async function checkData<M extends SyncModel>(model: M, raw: unknown): Promise<RowData[M]> {
  const parsed = dataSchemas[model].safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Rejected(`${issue?.path.join(".") || "data"}: ${issue?.message ?? "invalid"}`);
  }
  const data = parsed.data as RowData[M];
  if (model === "Transaction") return (await checkTransaction(data as RowData["Transaction"])) as RowData[M];
  if (model === "Category") {
    const c = data as RowData["Category"];
    if (Number(c.firstHalfTarget) > Number(c.monthlyTarget)) {
      throw new Rejected("The 1-15 target can't be more than the monthly target.");
    }
  }
  return data;
}

// -------------------------------------------------- push: activity summary

type ActivityEntity = "TRANSACTION" | "ACCOUNT" | "CATEGORY" | "LOAN_PAYMENT";

function activityFor(
  model: SyncModel,
  action: "CREATE" | "UPDATE" | "DELETE",
  before: AnyRow | null,
  after: AnyRow | null,
  device: PairedDevice
): Parameters<typeof recordActivity>[0] | null {
  const row = (after ?? before) as AnyRow;
  const by = ` · ${device.name}`;
  const verb = { CREATE: "Added", UPDATE: "Updated", DELETE: "Deleted" }[action];
  let entity: ActivityEntity;
  let summary: string;
  let snap: (r: AnyRow) => Record<string, unknown>;

  if (model === "Transaction") {
    entity = "TRANSACTION";
    const what = `${formatMoney(Number(row.amount))} ${String(row.entryType).toLowerCase().replace("_", " ")}`;
    summary = `${action === "CREATE" ? "Logged" : verb} ${what}`;
    snap = (r) => transactionSnapshot(r as unknown as Parameters<typeof transactionSnapshot>[0]);
  } else if (model === "Account") {
    entity = "ACCOUNT";
    summary = `${verb} account "${row.name}"`;
    snap = (r) => accountSnapshot(r as unknown as Parameters<typeof accountSnapshot>[0]);
  } else if (model === "Category") {
    entity = "CATEGORY";
    summary = `${verb} category "${row.name}"`;
    snap = (r) => categorySnapshot(r as unknown as Parameters<typeof categorySnapshot>[0]);
  } else if (model === "LoanPayment") {
    entity = "LOAN_PAYMENT";
    summary = `${verb} upcoming payment "${row.payee}"`;
    snap = (r) => loanPaymentSnapshot(r as unknown as Parameters<typeof loanPaymentSnapshot>[0]);
  } else {
    // Cutoff advances and Bes AI keyword hints aren't in the activity log on the web either.
    return null;
  }

  return {
    entity,
    action,
    entityId: row.id,
    summary: summary + by,
    before: before ? snap(before) : null,
    after: after ? snap(after) : null,
  };
}

// ------------------------------------------------------------- push: apply

function prismaErrorMessage(err: unknown): string | null {
  const code = (err as { code?: string })?.code;
  if (code === "P2002") return "That name is already used.";
  if (code === "P2003") return "It points at something that doesn't exist.";
  return null;
}

/** The server's current copy of the op's row, for the phone to keep when its change loses. */
async function serverRow(op: PushOp): Promise<Record<string, unknown> | null> {
  const row = await delegate(op.model).findUnique({ where: { id: op.id } });
  return row ? serializeRow(row) : null;
}

/** Whether the phone's change should win over the server row as it is now. */
function phoneWins(op: PushOp, current: { updatedAt: Date }, skewMs: number): boolean {
  if (op.baseUpdatedAt && Date.parse(op.baseUpdatedAt) === current.updatedAt.getTime()) return true;
  return Date.parse(op.changedAt) + skewMs > current.updatedAt.getTime();
}

async function applyOp(op: PushOp, skewMs: number, device: PairedDevice): Promise<PushResult> {
  const rows = delegate(op.model);
  const current = await rows.findUnique({ where: { id: op.id } });

  if (op.action === "delete") {
    if (!current) return { opId: op.opId, status: "applied", updatedAt: null };
    if (op.model === "Account" || op.model === "Category") {
      throw new Rejected("Accounts and categories can't be deleted. Archive them instead.");
    }
    if (!phoneWins(op, current, skewMs)) return { opId: op.opId, status: "stale", row: await serverRow(op) };

    if (op.model === "Transaction") {
      await prisma.$transaction([
        // Same as the web: a transaction posted by "Mark paid" puts its bill back to unpaid.
        prisma.loanPayment.updateMany({ where: { transactionId: op.id }, data: { paid: false, transactionId: null } }),
        prisma.transaction.delete({ where: { id: op.id } }),
      ]);
    } else if (op.model === "LoanPayment") {
      if (current.paid) throw new Rejected("Unmark it as paid before deleting it.");
      await prisma.loanPayment.delete({ where: { id: op.id } });
    } else if (op.model === "CategoryHint") {
      await prisma.categoryHint.delete({ where: { id: op.id } });
    } else {
      await prisma.cutoffAdvance.delete({ where: { id: op.id } });
    }

    const log = activityFor(op.model, "DELETE", current, null, device);
    if (log) await recordActivity(log);
    return { opId: op.opId, status: "applied", updatedAt: null };
  }

  // upsert
  const data = await checkData(op.model, op.data);

  if (current) {
    if (!phoneWins(op, current, skewMs)) return { opId: op.opId, status: "stale", row: await serverRow(op) };
    const saved = await rows.update({ where: { id: op.id }, data });
    const log = activityFor(op.model, "UPDATE", current, saved, device);
    if (log) await recordActivity(log);
    return { opId: op.opId, status: "applied", updatedAt: saved.updatedAt.toISOString() };
  }

  // Not on the server. If it was deleted after the phone's edit, the delete wins.
  const tombstone = await prisma.syncTombstone.findUnique({
    where: { model_id: { model: op.model, id: op.id } },
  });
  if (tombstone && Date.parse(op.changedAt) + skewMs < tombstone.deletedAt.getTime()) {
    return { opId: op.opId, status: "stale", row: await serverRow(op) };
  }
  const saved = await rows.create({ data: { id: op.id, ...data } });
  const log = activityFor(op.model, "CREATE", null, saved, device);
  if (log) await recordActivity(log);
  return { opId: op.opId, status: "applied", updatedAt: saved.updatedAt.toISOString() };
}

/** Applies the ops in order, each on its own: one failing doesn't stop the rest. */
export async function pushChanges(
  input: z.infer<typeof pushSchema>,
  device: PairedDevice
): Promise<{ results: PushResult[]; changed: boolean }> {
  const skewMs = Date.now() - Date.parse(input.sentAt);
  const results: PushResult[] = [];
  for (const op of input.ops) {
    try {
      results.push(await applyOp(op, skewMs, device));
    } catch (err) {
      const message = err instanceof Rejected ? err.message : prismaErrorMessage(err);
      if (message) {
        results.push({ opId: op.opId, status: "rejected", error: message, row: await serverRow(op).catch(() => null) });
        continue;
      }
      console.error("Sync push op failed:", op.model, op.action, err);
      results.push({ opId: op.opId, status: "error", error: "Server error. Will retry." });
    }
  }
  return { results, changed: results.some((r) => r.status === "applied") };
}
