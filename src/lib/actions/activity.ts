"use server";

import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma/client";
import { isValidPasscode } from "@/lib/auth";
import {
  transactionSnapshot,
  accountSnapshot,
  categorySnapshot,
  loanPaymentSnapshot,
} from "@/lib/activity-snapshots";

type Entity = "TRANSACTION" | "ACCOUNT" | "CATEGORY" | "LOAN_PAYMENT";
type Action = "CREATE" | "UPDATE" | "DELETE";

export async function recordActivity(params: {
  entity: Entity;
  action: Action;
  entityId: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}) {
  return prisma.activityLog.create({
    data: {
      entity: params.entity,
      action: params.action,
      entityId: params.entityId,
      summary: params.summary,
      before: (params.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (params.after ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

export async function getRecentActivity(page = 1, pageSize = 5) {
  const skip = (Math.max(1, page) - 1) * pageSize;
  const [rows, total] = await Promise.all([
    prisma.activityLog.findMany({
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
    }),
    prisma.activityLog.count(),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      entity: r.entity,
      action: r.action,
      summary: r.summary,
      undone: r.undoneAt !== null,
      createdAt: r.createdAt.toISOString(),
      when: dayjs(r.createdAt).format("MMM D, h:mm A"),
    })),
    page: Math.max(1, page),
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

async function undoTransaction(log: {
  entityId: string;
  action: Action;
  before: unknown;
}) {
  if (log.action === "CREATE") {
    await prisma.$transaction([
      prisma.loanPayment.updateMany({
        where: { transactionId: log.entityId },
        data: { paid: false, transactionId: null },
      }),
      prisma.transaction.delete({ where: { id: log.entityId } }),
    ]);
    return;
  }
  const d = log.before as ReturnType<typeof transactionSnapshot>;
  const data = {
    date: new Date(d.date),
    entryType: d.entryType as never,
    amount: d.amount,
    person: d.person as never,
    particulars: d.particulars,
    accountId: d.accountId,
    categoryId: d.categoryId,
    toAccountId: d.toAccountId,
    isSalaryIncome: d.isSalaryIncome,
    periodOverride: d.periodOverride ? new Date(d.periodOverride) : null,
    // Older log entries predate this field.
    isAdjustment: d.isAdjustment ?? false,
  };
  if (log.action === "DELETE") {
    await prisma.transaction.create({ data: { id: log.entityId, ...data } });
  } else {
    await prisma.transaction.update({ where: { id: log.entityId }, data });
  }
}

async function undoAccount(log: { entityId: string; action: Action; before: unknown }) {
  if (log.action === "CREATE") {
    const [txCount, loanCount] = await Promise.all([
      prisma.transaction.count({ where: { OR: [{ accountId: log.entityId }, { toAccountId: log.entityId }] } }),
      prisma.loanPayment.count({ where: { accountId: log.entityId } }),
    ]);
    if (txCount + loanCount > 0) {
      throw new UndoBlocked("This account already has transactions or payments — archive it instead.");
    }
    await prisma.account.delete({ where: { id: log.entityId } });
    return;
  }
  const d = log.before as ReturnType<typeof accountSnapshot>;
  const data = {
    name: d.name,
    type: d.type as never,
    archived: d.archived,
    sortOrder: d.sortOrder,
    monthlyTarget: d.monthlyTarget,
    openingBalance: d.openingBalance,
  };
  if (log.action === "DELETE") {
    await prisma.account.create({ data: { id: log.entityId, ...data } });
  } else {
    // Leave sortOrder alone: accounts may have been reordered since, and
    // restoring an old position would collide with another account's.
    const { sortOrder: _sortOrder, ...rest } = data;
    void _sortOrder;
    await prisma.account.update({ where: { id: log.entityId }, data: rest });
  }
}

async function undoCategory(log: { entityId: string; action: Action; before: unknown }) {
  if (log.action === "CREATE") {
    const [txCount, loanCount] = await Promise.all([
      prisma.transaction.count({ where: { categoryId: log.entityId } }),
      prisma.loanPayment.count({ where: { categoryId: log.entityId } }),
    ]);
    if (txCount + loanCount > 0) {
      throw new UndoBlocked("This category already has transactions or payments — archive it instead.");
    }
    // Bes AI's learned keyword hints point at categories too.
    await prisma.$transaction([
      prisma.categoryHint.deleteMany({ where: { categoryId: log.entityId } }),
      prisma.category.delete({ where: { id: log.entityId } }),
    ]);
    return;
  }
  const d = log.before as ReturnType<typeof categorySnapshot>;
  const data = {
    name: d.name,
    kind: d.kind as never,
    monthlyTarget: d.monthlyTarget,
    goalTarget: d.goalTarget,
    firstHalfTarget: d.firstHalfTarget,
    isCommittedSpend: d.isCommittedSpend,
    archived: d.archived,
    sortOrder: d.sortOrder,
  };
  if (log.action === "DELETE") {
    await prisma.category.create({ data: { id: log.entityId, ...data } });
  } else {
    const { sortOrder: _sortOrder, ...rest } = data;
    void _sortOrder;
    await prisma.category.update({ where: { id: log.entityId }, data: rest });
  }
}

async function undoLoanPayment(log: { entityId: string; action: Action; before: unknown }) {
  if (log.action === "CREATE") {
    await prisma.loanPayment.delete({ where: { id: log.entityId } });
    return;
  }
  const d = log.before as ReturnType<typeof loanPaymentSnapshot>;
  const data = {
    payee: d.payee,
    dueDate: new Date(d.dueDate),
    amount: d.amount,
    particulars: d.particulars,
    remainingBalance: d.remainingBalance,
    person: d.person as never,
    paid: d.paid,
    sortOrder: d.sortOrder,
    accountId: d.accountId,
    categoryId: d.categoryId,
    transactionId: d.transactionId,
  };
  if (log.action === "DELETE") {
    await prisma.loanPayment.create({ data: { id: log.entityId, ...data } });
  } else {
    await prisma.loanPayment.update({ where: { id: log.entityId }, data });
  }
}

class UndoBlocked extends Error {}

/** Current snapshot of the row a log entry points at, or null if it's gone. */
async function currentSnapshot(entity: Entity, id: string): Promise<Record<string, unknown> | null> {
  if (entity === "TRANSACTION") {
    const row = await prisma.transaction.findUnique({ where: { id } });
    return row && transactionSnapshot(row);
  }
  if (entity === "ACCOUNT") {
    const row = await prisma.account.findUnique({ where: { id } });
    return row && accountSnapshot(row);
  }
  if (entity === "CATEGORY") {
    const row = await prisma.category.findUnique({ where: { id } });
    return row && categorySnapshot(row);
  }
  const row = await prisma.loanPayment.findUnique({ where: { id } });
  return row && loanPaymentSnapshot(row);
}

/** True when the row still looks the way this log left it. Only compares keys
 * the log recorded (older logs have fewer fields) and ignores sortOrder, which
 * reordering changes without logging anything. */
function matchesAfter(after: unknown, current: Record<string, unknown>): boolean {
  if (!after || typeof after !== "object") return true;
  return Object.entries(after as Record<string, unknown>).every(
    ([key, value]) => key === "sortOrder" || JSON.stringify(current[key] ?? null) === JSON.stringify(value ?? null)
  );
}

export async function undoActivity(id: string): Promise<{ success?: true; error?: string }> {
  const log = await prisma.activityLog.findUnique({ where: { id } });
  if (!log) return { error: "Action not found." };
  if (log.undoneAt) return { error: "Already undone." };

  // Undo restores the whole "before" snapshot, so it must only run while the row
  // is still exactly how this action left it — otherwise it would silently
  // wipe a later edit (e.g. undoing an archive would also revert a target
  // changed afterwards, or undoing a loan edit would un-pay a paid loan).
  const current = await currentSnapshot(log.entity, log.entityId);
  if (log.action === "DELETE") {
    if (current) return { error: "Already restored." };
  } else if (!current) {
    return { error: "Can't undo — it was deleted since." };
  } else if (!matchesAfter(log.after, current)) {
    return { error: "Can't undo — it was changed again since. Undo the later change first." };
  }

  // Claim the log first so a double tap (or both phones) can't run the same undo twice.
  const claimed = await prisma.activityLog.updateMany({ where: { id, undoneAt: null }, data: { undoneAt: new Date() } });
  if (claimed.count === 0) return { error: "Already undone." };

  try {
    if (log.entity === "TRANSACTION") {
      await undoTransaction(log);
    } else if (log.entity === "ACCOUNT") {
      await undoAccount(log);
    } else if (log.entity === "CATEGORY") {
      await undoCategory(log);
    } else {
      await undoLoanPayment(log);
    }
  } catch (error) {
    await prisma.activityLog.update({ where: { id }, data: { undoneAt: null } });
    if (error instanceof UndoBlocked) return { error: error.message };
    return { error: "Could not undo — related data may have changed since." };
  }

  revalidatePath("/", "layout");

  return { success: true };
}

/**
 * Irreversible: wipes every transaction (accounts, categories, and their
 * targets are kept, so balances just reset to zero) plus the transaction
 * activity log, since those entries would otherwise point at rows that no
 * longer exist. Gated on the app passcode + a literal "DELETE" confirmation
 * on the client — this bypasses the normal undo system entirely.
 */
export async function clearAllTransactions(
  passcode: string,
  confirmation: string
): Promise<{ success?: true; error?: string }> {
  if (confirmation !== "DELETE") {
    return { error: 'Type "DELETE" exactly to confirm.' };
  }
  if (!(await isValidPasscode(passcode))) {
    return { error: "Wrong passcode." };
  }

  await prisma.$transaction([
    // Payments marked paid lose their posted expense too — put them back to
    // unpaid so a paid checkmark always has a real expense behind it.
    prisma.loanPayment.updateMany({ where: { paid: true }, data: { paid: false, transactionId: null } }),
    prisma.transaction.deleteMany({}),
    prisma.activityLog.deleteMany({ where: { entity: "TRANSACTION" } }),
  ]);

  revalidatePath("/", "layout");

  return { success: true };
}
