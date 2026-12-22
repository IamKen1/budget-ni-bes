import dayjs from "dayjs";
import type { SerializedLoanPayment } from "@/lib/queries";
import type { LoanPaymentDefaults } from "@/components/AddLoanPaymentForm";

/** YYYY-MM-DD of a date the forms saved as UTC midnight. */
export const dueKey = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

export type LoanSummary = {
  payee: string;
  /** Latest remaining balance entered (as of today), or null if never tracked. */
  remaining: number | null;
  asOf: string | null;
  /** First remaining balance ever entered, the starting point for progress. */
  startBalance: number | null;
  startAsOf: string | null;
  paidPct: number | null;
  monthly: number;
  /** "≈ Mar 2028", from remaining ÷ the latest payment amount. */
  payoffLabel: string | null;
  nextDue: SerializedLoanPayment | null;
  lastDue: string;
  particulars: string | null;
};

export type Bucket = { key: string; title: string; payments: SerializedLoanPayment[]; tone: "red" | "amber" | "plain" };

export function buildLoansOverview(payments: SerializedLoanPayment[], today: string, firstHalf: boolean) {
  const sorted = [...payments].sort((a, b) => dueKey(a.dueDate).localeCompare(dueKey(b.dueDate)));

  // Due dates group literally: "1-15" includes the 15th (see literalCutoffHalf in queries.ts).
  const t = dayjs(today);
  const thisEnd = firstHalf ? t.date(15).format("YYYY-MM-DD") : t.endOf("month").format("YYYY-MM-DD");
  const nextEnd = firstHalf
    ? t.endOf("month").format("YYYY-MM-DD")
    : t.add(1, "month").date(15).format("YYYY-MM-DD");

  const unpaid = sorted.filter((p) => !p.paid);
  const buckets: Bucket[] = [
    { key: "overdue", title: "Overdue", tone: "red", payments: unpaid.filter((p) => dueKey(p.dueDate) < today) },
    {
      key: "this",
      title: "This cutoff",
      tone: "amber",
      payments: unpaid.filter((p) => dueKey(p.dueDate) >= today && dueKey(p.dueDate) <= thisEnd),
    },
    {
      key: "next",
      title: "Next cutoff",
      tone: "plain",
      payments: unpaid.filter((p) => dueKey(p.dueDate) > thisEnd && dueKey(p.dueDate) <= nextEnd),
    },
    { key: "later", title: "Later", tone: "plain", payments: unpaid.filter((p) => dueKey(p.dueDate) > nextEnd) },
  ].filter((b) => b.payments.length > 0) as Bucket[];

  const paid = sorted.filter((p) => p.paid).reverse();

  const byPayee = new Map<string, SerializedLoanPayment[]>();
  for (const p of sorted) byPayee.set(p.payee, [...(byPayee.get(p.payee) ?? []), p]);

  const loans: LoanSummary[] = [];
  const templates: LoanPaymentDefaults[] = [];
  for (const [payee, list] of byPayee) {
    const latest = list[list.length - 1];
    const tracked = list.filter((p) => p.remainingBalance !== null);
    const upToToday = tracked.filter((p) => dueKey(p.dueDate) <= today);
    const current = upToToday[upToToday.length - 1] ?? tracked[0] ?? null;
    const start = tracked[0] ?? null;
    const remaining = current?.remainingBalance ?? null;
    const startBalance = start?.remainingBalance ?? null;
    const monthly = latest.amount;
    const paidPct =
      remaining !== null && startBalance && startBalance > 0
        ? Math.max(0, Math.min(100, Math.round(((startBalance - remaining) / startBalance) * 100)))
        : null;
    const monthsLeft = remaining !== null && monthly > 0 ? Math.ceil(remaining / monthly) : null;
    loans.push({
      payee,
      remaining,
      asOf: current ? dueKey(current.dueDate) : null,
      startBalance,
      startAsOf: start ? dueKey(start.dueDate) : null,
      paidPct,
      monthly,
      payoffLabel:
        monthsLeft !== null && remaining! > 0 && current
          ? `≈ ${dayjs(dueKey(current.dueDate)).add(monthsLeft, "month").format("MMM YYYY")}`
          : null,
      nextDue: list.find((p) => !p.paid && dueKey(p.dueDate) >= today) ?? list.find((p) => !p.paid) ?? null,
      lastDue: dueKey(latest.dueDate),
      particulars: latest.particulars,
    });
    templates.push({
      payee,
      dueDate: dayjs(dueKey(latest.dueDate)).add(1, "month").format("YYYY-MM-DD"),
      amount: latest.amount,
      particulars: latest.particulars,
      accountId: latest.accountId,
      categoryId: latest.categoryId,
      person: latest.person,
      lastRemaining: latest.remainingBalance ?? current?.remainingBalance ?? null,
    });
  }

  // Most recently active first; loans with a balance before plain bills.
  const recency = (l: LoanSummary) => l.nextDue ? dueKey(l.nextDue.dueDate) : l.lastDue;
  loans.sort((a, b) => Number(b.remaining !== null) - Number(a.remaining !== null) || recency(b).localeCompare(recency(a)));
  templates.sort((a, b) => b.dueDate.localeCompare(a.dueDate));

  const dueThisCutoff = unpaid.filter((p) => dueKey(p.dueDate) <= thisEnd).reduce((s, p) => s + p.amount, 0);
  const totalOwed = loans.reduce((s, l) => s + (l.remaining ?? 0), 0);
  const nextPayment = unpaid.find((p) => dueKey(p.dueDate) >= today) ?? null;
  const overdueCount = unpaid.filter((p) => dueKey(p.dueDate) < today).length;

  return { buckets, paid, loans, templates, dueThisCutoff, totalOwed, nextPayment, overdueCount };
}
