import dayjs from "dayjs";
import Link from "next/link";
import type { ExpenseItem, FrequentExpense, LoanReport, ReportData, SavingsFundReport } from "@/lib/reports";
import { PASS_THROUGH_SAVINGS_FUNDS } from "@/lib/reports";
import { Card, Empty, Money, SERIES, Tip, percent } from "@/components/reports/ui";

export function SpendingPatterns({
  weekdays,
  frontLoading,
  avgDaily,
}: {
  weekdays: ReportData["weekdays"];
  frontLoading: ReportData["frontLoading"];
  avgDaily: number;
}) {
  const max = Math.max(...weekdays.map((d) => d.total), 1);
  const total = weekdays.reduce((s, d) => s + d.total, 0);
  return (
    <Card title="Spending habits" subtitle="When the money goes out">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Average per day</p>
          <p className="mt-0.5 text-base font-semibold tabular-nums">
            <Money value={avgDaily} />
          </p>
        </div>
        <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60">
          <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Spent in first 3 days of a cutoff</p>
          <p
            className={`mt-0.5 text-base font-semibold tabular-nums ${
              frontLoading && frontLoading.share >= 0.4 ? "text-amber-600 dark:text-amber-400" : ""
            }`}
          >
            {frontLoading ? percent(frontLoading.share) : "—"}
          </p>
          {frontLoading && (
            <p className="text-[0.625rem] text-zinc-400">
              avg of {frontLoading.cutoffs} cutoffs · 3 of ~15 days ≈ 20% is even pace
            </p>
          )}
        </div>
      </div>

      <p className="mb-2 mt-4 text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">By day of the week</p>
      {total === 0 ? (
        <Empty>No expenses in this period.</Empty>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {weekdays.map((d) => (
            <li key={d.day} className="flex items-center gap-2 text-xs">
              <span className="w-8 shrink-0 text-zinc-500 dark:text-zinc-400">{d.day}</span>
              <Tip
                className="block h-3 flex-1"
                tip={
                  <>
                    {d.day}: <Money value={d.total} /> over {d.count} {d.count === 1 ? "expense" : "expenses"}
                  </>
                }
              >
                <span
                  className={`block h-full rounded-r ${SERIES.orange.bg}`}
                  style={{ width: `${Math.max((d.total / max) * 100, d.total > 0 ? 1 : 0)}%` }}
                />
              </Tip>
              <span className="w-10 shrink-0 text-right tabular-nums text-zinc-500 dark:text-zinc-400">
                {percent(d.total / total)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function TopExpenses({ items }: { items: ExpenseItem[] }) {
  return (
    <Card title="Biggest expenses" subtitle="Top 10 single expenses in this period">
      {items.length === 0 ? (
        <Empty>No expenses in this period.</Empty>
      ) : (
        <ol className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {items.map((e, i) => (
            <li key={e.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
              <span className="w-4 shrink-0 text-right text-[0.6875rem] font-semibold text-zinc-400">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{e.note || e.category || "Expense"}</p>
                <p className="truncate text-[0.6875rem] text-zinc-400">
                  {dayjs(e.date).format("MMM D")} · {e.category ?? "No category"}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums">
                <Money value={e.amount} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function FrequentExpenses({ items }: { items: FrequentExpense[] }) {
  return (
    <Card title="Most frequent expenses" subtitle="Small repeat buys add up — grouped by note">
      {items.length === 0 ? (
        <Empty>No repeated expense notes yet. Adding a short note to each expense makes this useful.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {items.map((f) => (
            <li key={f.note} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
              <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-zinc-100 px-1.5 text-[0.6875rem] font-semibold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {f.count}×
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{f.note}</p>
                <p className="truncate text-[0.6875rem] text-zinc-400">
                  {f.category ?? "No category"} · avg <Money value={f.average} />
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums">
                <Money value={f.total} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SavingsReport({ funds }: { funds: SavingsFundReport[] }) {
  const deposits = funds.reduce((s, f) => s + f.deposits, 0);
  const withdrawals = funds.reduce((s, f) => s + f.withdrawals, 0);
  return (
    <Card
      title="Savings discipline"
      subtitle={`Deposits vs withdrawals in this period · excludes ${PASS_THROUGH_SAVINGS_FUNDS.join(", ")}`}
    >
      {funds.length === 0 ? (
        <Empty>No savings funds yet.</Empty>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Put in</p>
              <p className="text-sm font-semibold tabular-nums">
                <Money value={deposits} />
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Taken out</p>
              <p
                className={`text-sm font-semibold tabular-nums ${
                  withdrawals > 0 ? "text-amber-600 dark:text-amber-400" : ""
                }`}
              >
                <Money value={withdrawals} />
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Net</p>
              <p className="text-sm font-semibold tabular-nums">
                <Money value={deposits - withdrawals} />
              </p>
            </div>
          </div>
          <ul className="mt-4 flex flex-col gap-3">
            {funds.map((f) => {
              const goalPct = f.goal > 0 ? Math.min(1, Math.max(0, f.balance / f.goal)) : null;
              return (
                <li key={f.id}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{f.name}</span>
                    <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">
                      <Money value={f.balance} />
                      {f.goal > 0 && (
                        <>
                          {" "}
                          / <Money value={f.goal} />
                        </>
                      )}
                    </span>
                  </div>
                  {goalPct !== null && (
                    <div className="mt-1 h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div className={`h-full rounded-full ${SERIES.aqua.bg}`} style={{ width: `${goalPct * 100}%` }} />
                    </div>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-zinc-400">
                    +<Money value={f.deposits} /> in
                    {f.withdrawalCount > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        {" "}
                        · −<Money value={f.withdrawals} /> out ({f.withdrawalCount}×)
                      </span>
                    )}
                    {goalPct !== null && <> · {percent(goalPct)} of goal</>}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}

export function LoansReport({ loans }: { loans: LoanReport }) {
  return (
    <Card
      title="Bills & loans"
      subtitle="Payments due in this period"
      action={
        <Link href="/loans" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
          Open Loans
        </Link>
      }
    >
      {loans.dueCount === 0 ? (
        <Empty>No payments were due in this period.</Empty>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Paid</p>
              <p className="text-sm font-semibold tabular-nums">
                {loans.paidCount} / {loans.dueCount}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Paid late</p>
              <p
                className={`text-sm font-semibold tabular-nums ${
                  loans.paidLateCount > 0 ? "text-amber-600 dark:text-amber-400" : ""
                }`}
              >
                {loans.paidLateCount}
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-950/60">
              <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">Overdue</p>
              <p
                className={`text-sm font-semibold tabular-nums ${
                  loans.overdue.length > 0 ? "text-red-600 dark:text-red-400" : ""
                }`}
              >
                {loans.overdue.length}
              </p>
            </div>
          </div>
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
            <Money value={loans.paidTotal} /> paid of <Money value={loans.dueTotal} /> due.
          </p>
          {loans.overdue.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              {loans.overdue.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">
                    <span className="font-medium">{l.payee}</span>
                    <span className="text-zinc-400"> · due {dayjs(l.dueDate).format("MMM D")}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-red-600 dark:text-red-400">
                    <Money value={l.amount} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
