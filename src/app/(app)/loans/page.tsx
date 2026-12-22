import Link from "next/link";
import dayjs from "dayjs";
import { getLoanPaymentsByMonth, getAllAccounts, getAllCategories } from "@/lib/queries";
import { manilaTodayISO } from "@/lib/dates";
import { buildLoansOverview, dueKey, type LoanSummary } from "@/lib/loans-overview";
import { LoanPaymentRow } from "@/components/LoanPaymentRow";
import { MaskableAmount } from "@/components/MaskableAmount";
import { AddNextButton, AddPaymentButton, AddPaymentSheetProvider } from "@/components/loans/AddPaymentSheet";

export default async function LoansPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const tab = tabParam === "paid" ? "paid" : "upcoming";

  const [groups, accounts, categories] = await Promise.all([
    getLoanPaymentsByMonth(),
    getAllAccounts(),
    getAllCategories(),
  ]);
  const activeAccounts = accounts.filter((a) => !a.archived);
  // Paying a loan posts an EXPENSE, so only expense categories make sense here.
  const activeCategories = categories.filter((c) => !c.archived && c.kind === "EXPENSE");

  const today = manilaTodayISO();
  const firstHalf = Number(today.slice(8)) <= 15;
  const o = buildLoansOverview(
    groups.flatMap((g) => g.payments),
    today,
    firstHalf
  );
  const withBalance = o.loans.filter((l) => l.remaining !== null);
  const bills = o.loans.filter((l) => l.remaining === null);
  const rowProps = { accounts: activeAccounts, categories: activeCategories, today };

  const daysTo = (iso: string) => dayjs(iso).diff(dayjs(today), "day");

  return (
    <AddPaymentSheetProvider accounts={activeAccounts} categories={activeCategories} templates={o.templates}>
      <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
        <header className="flex items-center justify-between gap-3 pt-2">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">Loans &amp; bills</h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">What’s due, and how much is left to pay</p>
          </div>
          <AddPaymentButton />
        </header>

        {/* Summary */}
        <section className="rounded-[22px] bg-zinc-900 p-4 text-white shadow-sm dark:border dark:border-zinc-800">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[0.6875rem] font-medium text-white/60">Due this cutoff</p>
              <MaskableAmount value={o.dueThisCutoff} className="text-2xl font-bold tracking-tight tabular-nums" />
              {o.overdueCount > 0 && (
                <p className="mt-0.5 text-[0.6875rem] font-semibold text-red-300">{o.overdueCount} overdue</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-[0.6875rem] font-medium text-white/60">Still owed on loans</p>
              <MaskableAmount value={o.totalOwed} className="text-2xl font-bold tracking-tight tabular-nums text-red-300" />
            </div>
          </div>
          {o.nextPayment && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-white/[0.07] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[0.6875rem] font-medium text-white/60">Next payment</p>
                <p className="truncate text-sm font-semibold">
                  {o.nextPayment.payee}
                  <span className="font-normal text-white/60">
                    {" "}
                    · {dayjs(dueKey(o.nextPayment.dueDate)).format("MMM D")} · {dueIn(daysTo(dueKey(o.nextPayment.dueDate)))}
                  </span>
                </p>
              </div>
              <MaskableAmount value={o.nextPayment.amount} className="shrink-0 text-sm font-bold tabular-nums" />
            </div>
          )}
        </section>

        {/* Upcoming / Paid */}
        <section className="flex flex-col gap-3">
          <nav aria-label="Payments" className="flex gap-0.5 self-start rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-900">
            {(
              [
                { key: "upcoming", label: "Upcoming", href: "/loans" },
                { key: "paid", label: "Paid", href: "/loans?tab=paid" },
              ] as const
            ).map((t) => (
              <Link
                key={t.key}
                href={t.href}
                scroll={false}
                aria-current={tab === t.key ? "page" : undefined}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  tab === t.key ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>

          {tab === "upcoming" ? (
            o.buckets.length > 0 ? (
              o.buckets.map((b) => (
                <div key={b.key}>
                  <div className="flex items-baseline justify-between px-1 pb-1.5">
                    <h2
                      className={`text-xs font-bold uppercase tracking-wide ${
                        b.tone === "red" ? "text-red-600 dark:text-red-400" : b.tone === "amber" ? "text-amber-700 dark:text-amber-400" : "text-zinc-400"
                      }`}
                    >
                      {b.title}
                    </h2>
                    <MaskableAmount
                      value={b.payments.reduce((s, p) => s + p.amount, 0)}
                      className="text-xs font-semibold text-zinc-500 dark:text-zinc-400"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                    {b.payments.map((p) => (
                      <LoanPaymentRow key={p.id} loan={p} {...rowProps} />
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-400 dark:border-zinc-700">
                Nothing due. Tap <span className="font-semibold">Add</span> to add the next payment.
              </div>
            )
          ) : o.paid.length > 0 ? (
            <div className="flex flex-col gap-0.5 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              {o.paid.map((p) => (
                <LoanPaymentRow key={p.id} loan={p} {...rowProps} />
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-400 dark:border-zinc-700">
              No paid payments yet.
            </p>
          )}
        </section>

        {/* Loans with a balance */}
        {withBalance.length > 0 && (
          <section>
            <div className="flex items-baseline justify-between px-1 pb-2">
              <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Your loans</h2>
              <span className="text-xs text-zinc-400">{withBalance.length} loans</span>
            </div>
            <div className="flex flex-col gap-2.5">
              {withBalance.map((l) => (
                <LoanCard key={l.payee} loan={l} today={today} />
              ))}
            </div>
          </section>
        )}

        {/* Bills / one-offs without a balance */}
        {bills.length > 0 && (
          <section>
            <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Other bills</h2>
            <ul className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              {bills.map((b) => (
                <li key={b.payee} className="flex items-center gap-3 border-b border-zinc-100 px-4 py-2.5 last:border-b-0 dark:border-zinc-800">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.payee}</p>
                    <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
                      {b.nextDue
                        ? `Next ${dayjs(dueKey(b.nextDue.dueDate)).format("MMM D")}`
                        : `Last due ${dayjs(b.lastDue).format("MMM D")}`}{" "}
                      · <MaskableAmount value={b.monthly} />
                    </p>
                  </div>
                  {!b.nextDue && <AddNextButton payee={b.payee} label="Add next" />}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AddPaymentSheetProvider>
  );
}

function dueIn(days: number): string {
  if (days < 0) return `${-days} ${days === -1 ? "day" : "days"} overdue`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

function LoanCard({ loan, today }: { loan: LoanSummary; today: string }) {
  const done = (loan.remaining ?? 0) <= 0;
  const pct = done ? 100 : loan.paidPct ?? 0;
  const next = loan.nextDue ? dueKey(loan.nextDue.dueDate) : null;
  const overdue = next !== null && next < today;
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[0.9375rem] font-semibold">{loan.payee}</p>
          <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
            <MaskableAmount value={loan.monthly} /> / month
            {loan.particulars && <> · {loan.particulars}</>}
          </p>
        </div>
        <div className="shrink-0 text-right">
          {done ? (
            <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">Paid off</p>
          ) : (
            <MaskableAmount value={loan.remaining ?? 0} className="text-base font-bold tabular-nums" />
          )}
          <p className="text-[0.6875rem] text-zinc-400">{loan.asOf ? `left as of ${dayjs(loan.asOf).format("MMM D")}` : ""}</p>
        </div>
      </div>

      <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden>
        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(pct, 2)}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between gap-2 text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">
        <span>
          {loan.startBalance !== null && loan.remaining !== null && loan.remaining > loan.startBalance && loan.startAsOf
            ? `Balance went up since ${dayjs(loan.startAsOf).format("MMM")} (new purchases?)`
            : loan.paidPct !== null && loan.startAsOf
            ? `${pct}% paid since ${dayjs(loan.startAsOf).format("MMM")}`
            : "Progress starts after the next balance update"}
        </span>
        {loan.payoffLabel && <span>Paid off {loan.payoffLabel}</span>}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <p className={`text-xs ${overdue ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}`}>
          {next ? (
            <>
              Next: {dayjs(next).format("MMM D")} · {dueIn(dayjs(next).diff(dayjs(today), "day"))}
            </>
          ) : done ? (
            "No more payments"
          ) : (
            "No upcoming payment added"
          )}
        </p>
        {!next && !done && <AddNextButton payee={loan.payee} />}
      </div>
    </div>
  );
}
