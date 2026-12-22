"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/format";
import { recordActivity } from "@/lib/actions/activity";
import { loanPaymentSnapshot } from "@/lib/activity-snapshots";
import { manilaToday } from "@/lib/dates";

function revalidateLoans() {
  revalidatePath("/", "layout");
}

const loanPaymentSchema = z.object({
  payee: z.string().trim().min(1).max(80),
  dueDate: z.string().min(1),
  amount: z.coerce.number().positive(),
  particulars: z.string().optional(),
  remainingBalance: z.coerce.number().min(0).optional(),
  person: z.enum(["JENNA", "KENNETH", "SHARED"]),
  accountId: z.string().min(1),
  categoryId: z.string().optional(),
});

/** Marking a payment paid posts an EXPENSE under its category, so the category
 * has to be an expense one — a savings fund there would skew both totals. */
async function checkLoanCategory(categoryId: string | undefined): Promise<string | null> {
  if (!categoryId) return null;
  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category) return "That category no longer exists — reload and pick another.";
  if (category.kind !== "EXPENSE") return `"${category.name}" is a savings fund — pick an expense category.`;
  return null;
}

export async function createLoanPayment(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  const result = loanPaymentSchema.safeParse({
    payee: formData.get("payee"),
    dueDate: formData.get("dueDate"),
    amount: formData.get("amount"),
    particulars: formData.get("particulars") || undefined,
    remainingBalance: formData.get("remainingBalance") || undefined,
    person: formData.get("person"),
    accountId: formData.get("accountId"),
    categoryId: formData.get("categoryId") || undefined,
  });
  if (!result.success) return { error: "Please fill in a valid amount, payee, due date, and account." };
  const parsed = result.data;

  const categoryError = await checkLoanCategory(parsed.categoryId);
  if (categoryError) return { error: categoryError };

  const loan = await prisma.loanPayment.create({
    data: {
      payee: parsed.payee,
      dueDate: new Date(parsed.dueDate),
      amount: parsed.amount,
      particulars: parsed.particulars || null,
      remainingBalance: parsed.remainingBalance ?? null,
      person: parsed.person,
      accountId: parsed.accountId,
      categoryId: parsed.categoryId || null,
    },
  });

  const activity = await recordActivity({
    entity: "LOAN_PAYMENT",
    action: "CREATE",
    entityId: loan.id,
    summary: `Added upcoming payment "${loan.payee}" (${formatMoney(parsed.amount)})`,
    after: loanPaymentSnapshot(loan),
  });

  revalidateLoans();
  return { activityId: activity.id };
}

export async function updateLoanPayment(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "Missing loan payment id." };

  const before = await prisma.loanPayment.findUnique({ where: { id } });
  if (!before) return { error: "Upcoming payment not found." };
  if (before.paid) return { error: "Unmark as paid before editing this row." };

  const parsed = loanPaymentSchema.safeParse({
    payee: formData.get("payee"),
    dueDate: formData.get("dueDate"),
    amount: formData.get("amount"),
    particulars: formData.get("particulars") || undefined,
    remainingBalance: formData.get("remainingBalance") || undefined,
    person: formData.get("person"),
    accountId: formData.get("accountId"),
    categoryId: formData.get("categoryId") || undefined,
  });
  if (!parsed.success) return { error: "Please fill in a valid amount, payee, and account." };
  const data = parsed.data;

  const categoryError = await checkLoanCategory(data.categoryId);
  if (categoryError) return { error: categoryError };

  const loan = await prisma.loanPayment.update({
    where: { id },
    data: {
      payee: data.payee,
      dueDate: new Date(data.dueDate),
      amount: data.amount,
      particulars: data.particulars || null,
      remainingBalance: data.remainingBalance ?? null,
      person: data.person,
      accountId: data.accountId,
      categoryId: data.categoryId || null,
    },
  });

  const activity = await recordActivity({
    entity: "LOAN_PAYMENT",
    action: "UPDATE",
    entityId: id,
    summary: `Updated upcoming payment "${loan.payee}"`,
    before: loanPaymentSnapshot(before),
    after: loanPaymentSnapshot(loan),
  });

  revalidateLoans();
  return { success: true as const, activityId: activity.id };
}

export async function deleteLoanPayment(id: string) {
  const loan = await prisma.loanPayment.findUnique({ where: { id } });
  if (!loan) return { error: "Upcoming payment not found." };
  if (loan.paid) return { error: "Unmark as paid before deleting this row." };

  await prisma.loanPayment.delete({ where: { id } });

  const activity = await recordActivity({
    entity: "LOAN_PAYMENT",
    action: "DELETE",
    entityId: id,
    summary: `Deleted upcoming payment "${loan.payee}"`,
    before: loanPaymentSnapshot(loan),
  });

  revalidateLoans();
  return { activityId: activity.id };
}

/**
 * Checking a row's Status posts a real linked Transaction (so account balances
 * stay in sync); unchecking it removes that transaction again. This is a
 * compound, atomic action — not funneled through the generic undo/activity
 * log like plain row edits, since it touches two tables at once.
 */
export async function toggleLoanPaymentPaid(id: string) {
  const loan = await prisma.loanPayment.findUnique({ where: { id } });
  if (!loan) return { error: "Upcoming payment not found." };

  // Each branch first flips `paid` with a conditional updateMany inside the
  // transaction, and only proceeds if that actually changed the row — so a
  // double tap (or both phones at once) can't post the expense twice, or
  // delete it twice.
  if (!loan.paid) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.loanPayment.updateMany({ where: { id, paid: false }, data: { paid: true } });
      if (claimed.count === 0) return;
      const posted = await tx.transaction.create({
        data: {
          // Today in Manila, stored like a form-picked date — new Date() on the
          // UTC server would date a morning payment as the previous day.
          date: manilaToday(),
          entryType: "EXPENSE",
          amount: loan.amount,
          person: loan.person,
          particulars: loan.particulars ? `${loan.payee} — ${loan.particulars}` : loan.payee,
          accountId: loan.accountId,
          categoryId: loan.categoryId,
        },
      });
      await tx.loanPayment.update({ where: { id }, data: { transactionId: posted.id } });
    });
  } else {
    await prisma.$transaction(async (tx) => {
      const current = await tx.loanPayment.findUnique({ where: { id } });
      if (!current?.paid) return;
      await tx.loanPayment.update({ where: { id }, data: { paid: false, transactionId: null } });
      if (current.transactionId) {
        await tx.transaction.deleteMany({ where: { id: current.transactionId } });
      }
    });
  }

  revalidateLoans();
  return { paid: !loan.paid };
}
