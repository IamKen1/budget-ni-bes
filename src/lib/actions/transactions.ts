"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/format";
import { recordActivity } from "@/lib/actions/activity";
import { transactionSnapshot } from "@/lib/activity-snapshots";

const transactionSchema = z.object({
  date: z.string().min(1),
  entryType: z.enum(["INCOME", "EXPENSE", "SAVINGS_DEPOSIT", "SAVINGS_WITHDRAW", "TRANSFER"]),
  amount: z.coerce.number().positive(),
  person: z.enum(["JENNA", "KENNETH", "SHARED"]),
  particulars: z.string().optional(),
  accountId: z.string().min(1),
  categoryId: z.string().optional(),
  toAccountId: z.string().optional(),
  isSalaryIncome: z.coerce.boolean().optional(),
  periodOverride: z.string().optional(),
});

type ParsedTransaction = z.infer<typeof transactionSchema>;

function parseTransactionForm(formData: FormData) {
  return transactionSchema.safeParse({
    date: formData.get("date"),
    entryType: formData.get("entryType"),
    amount: formData.get("amount"),
    person: formData.get("person"),
    particulars: formData.get("particulars") || undefined,
    accountId: formData.get("accountId"),
    categoryId: formData.get("categoryId") || undefined,
    toAccountId: formData.get("toAccountId") || undefined,
    isSalaryIncome: formData.get("isSalaryIncome") || undefined,
    periodOverride: formData.get("periodOverride") || undefined,
  });
}

function parseErrorMessage(error: z.ZodError) {
  const field = error.issues[0]?.path[0];
  if (field === "amount") return "Enter an amount greater than zero.";
  if (field === "date") return "Pick a date.";
  if (field === "accountId") return "Pick an account.";
  return "Please check the transaction details.";
}

/** Cross-field checks the schema alone can't express — without these, a
 * category of the wrong kind, a missing category, or a transfer into the same
 * account would save fine and quietly throw the totals off. Returns an error
 * message, or null when the transaction is valid. */
async function validateRelations(data: ParsedTransaction): Promise<string | null> {
  const account = await prisma.account.findUnique({ where: { id: data.accountId } });
  if (!account) return "That account no longer exists — reload and pick another.";

  if (data.entryType === "TRANSFER") {
    if (!data.toAccountId) return "Pick the account to transfer to.";
    if (data.toAccountId === data.accountId) return "Transfer to a different account.";
    const to = await prisma.account.findUnique({ where: { id: data.toAccountId } });
    if (!to) return "The destination account no longer exists — reload and pick another.";
    return null;
  }

  const neededKind =
    data.entryType === "EXPENSE" ? "EXPENSE" : data.entryType === "INCOME" ? null : "SAVINGS";
  if (neededKind) {
    if (!data.categoryId) {
      return neededKind === "EXPENSE" ? "Pick a category." : "Pick a savings fund.";
    }
    const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
    if (!category) return "That category no longer exists — reload and pick another.";
    if (category.kind !== neededKind) {
      return neededKind === "EXPENSE"
        ? `"${category.name}" is a savings fund — pick an expense category.`
        : `"${category.name}" is an expense category — pick a savings fund.`;
    }
  }
  return null;
}

function transactionData(data: ParsedTransaction) {
  return {
    date: new Date(data.date),
    entryType: data.entryType,
    amount: data.amount,
    person: data.person,
    particulars: data.particulars?.trim() || null,
    accountId: data.accountId,
    // INCOME has no category picker, so never keep one on it either.
    categoryId: data.entryType === "TRANSFER" || data.entryType === "INCOME" ? null : data.categoryId || null,
    toAccountId: data.entryType === "TRANSFER" ? data.toAccountId || null : null,
    isSalaryIncome: data.entryType === "INCOME" ? (data.isSalaryIncome ?? false) : false,
    periodOverride: data.periodOverride ? new Date(data.periodOverride) : null,
  };
}

function revalidateTransactions() {
  revalidatePath("/", "layout");
}

async function insertTransaction(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  const parsed = parseTransactionForm(formData);
  if (!parsed.success) return { error: parseErrorMessage(parsed.error) };

  const relationError = await validateRelations(parsed.data);
  if (relationError) return { error: relationError };

  const tx = await prisma.transaction.create({ data: transactionData(parsed.data) });

  const activity = await recordActivity({
    entity: "TRANSACTION",
    action: "CREATE",
    entityId: tx.id,
    summary: `Logged ${formatMoney(parsed.data.amount)} ${parsed.data.entryType.toLowerCase().replace("_", " ")}`,
    after: transactionSnapshot(tx),
  });

  revalidateTransactions();

  return { activityId: activity.id };
}

/** Mobile "New Transaction" page — returns { error } (instead of throwing to an
 * error page) when something's wrong; the page navigates to History itself on success. */
export async function createTransaction(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  return insertTransaction(formData);
}

/** Same as createTransaction but for the always-visible desktop quick-add form — stays on the page instead of redirecting. */
export async function quickAddTransaction(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  try {
    return await insertTransaction(formData);
  } catch {
    return { error: "Could not save that transaction — try again." };
  }
}

export async function updateTransactionFields(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing transaction id." };

  const parsed = parseTransactionForm(formData);
  if (!parsed.success) return { error: parseErrorMessage(parsed.error) };
  const data = parsed.data;

  const before = await prisma.transaction.findUnique({ where: { id } });
  if (!before) return { error: "Transaction not found." };

  const relationError = await validateRelations(data);
  if (relationError) return { error: relationError };

  const tx = await prisma.transaction.update({ where: { id }, data: transactionData(data) });

  const activity = await recordActivity({
    entity: "TRANSACTION",
    action: "UPDATE",
    entityId: id,
    summary: `Updated ${formatMoney(Number(tx.amount))} ${tx.entryType.toLowerCase().replace("_", " ")}`,
    before: transactionSnapshot(before),
    after: transactionSnapshot(tx),
  });

  revalidateTransactions();

  return { success: true as const, activityId: activity.id };
}

export async function deleteTransaction(id: string) {
  const tx = await prisma.transaction.findUnique({ where: { id } });
  if (!tx) return { error: "Transaction not found." };

  await prisma.$transaction([
    // A transaction posted by "Mark paid" on Loans — put that payment back to
    // unpaid, or it'd stay checked with no expense behind it.
    prisma.loanPayment.updateMany({ where: { transactionId: id }, data: { paid: false, transactionId: null } }),
    prisma.transaction.delete({ where: { id } }),
  ]);

  const activity = await recordActivity({
    entity: "TRANSACTION",
    action: "DELETE",
    entityId: id,
    summary: `Deleted ${formatMoney(Number(tx.amount))} ${tx.entryType.toLowerCase().replace("_", " ")}`,
    before: transactionSnapshot(tx),
  });

  revalidateTransactions();

  return { activityId: activity.id };
}
