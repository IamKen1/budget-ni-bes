import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getReportData, parseReportRange } from "@/lib/reports";
import { RangePicker } from "@/components/reports/ReportShell";
import { Money, StatTile, percent } from "@/components/reports/ui";

type Search = { tab?: string; range?: string; from?: string; to?: string; all?: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  // Old links (/reports?tab=ledger, /reports?from=…) went to the ledger.
  if (params.tab === "ledger" || params.from || params.to || params.all) {
    const q = new URLSearchParams();
    if (params.from) q.set("from", params.from);
    if (params.to) q.set("to", params.to);
    if (params.all) q.set("all", params.all);
    redirect(`/reports/ledger${q.size ? `?${q}` : ""}`);
  }

  const range = parseReportRange(params.range);
  const data = await getReportData(range);
  const { totals } = data;
  const r = `?range=${range}`;

  // ---- one-line previews for each report card ----
  const byTotal = [...data.categories].filter((c) => c.totalSpent > 0).sort((a, b) => b.totalSpent - a.totalSpent);
  const top = byTotal[0];
  const worst = [...data.categories]
    .filter((c) => c.cutoffsOver > 0)
    .sort((a, b) => b.overRate - a.overRate || b.totalOverspend - a.totalOverspend)[0];
  const week = data.comparisons.find((c) => c.key === "week");
  const busiest = [...data.weekdays].sort((a, b) => b.total - a.total)[0];
  const biggest = data.topExpenses[0];
  const savedTotal = data.savings.reduce((s, f) => s + f.balance, 0);
  const lastMonth = [...data.months].reverse().find((m) => m.complete) ?? data.months[data.months.length - 1];
  const badInsights = data.insights.filter((i) => i.tone === "bad" || i.tone === "warn").length;

  return (
    <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-4xl lg:px-8 lg:pt-6">
      <header className="flex flex-col gap-3 pt-2 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link href="/" className="mb-1 hidden text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 lg:inline-block">
            ← Dashboard
          </Link>
          <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">Reports</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{data.rangeLabel}</p>
        </div>
        <RangePicker range={range} path="/reports" />
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Spent"
          value={<Money value={totals.expense} />}
          sub={
            <>
              avg <Money value={totals.avgMonthlyExpense} /> / month
            </>
          }
        />
        <StatTile label="Income" value={<Money value={totals.income} />} sub={`${data.months.length} months`} />
        <StatTile
          label="Saved (net)"
          value={<Money value={totals.netSaved} />}
          sub={totals.savingsRate === null ? "No income logged" : `${percent(totals.savingsRate)} of income`}
          tone={totals.savingsRate !== null && totals.savingsRate < 0.1 ? "warn" : "default"}
        />
        <StatTile
          label="Budgets kept"
          value={totals.hitRate === null ? "—" : percent(totals.hitRate)}
          sub={totals.hitRate === null ? "No completed cutoffs yet" : `${totals.overCells} times over`}
          tone={totals.hitRate === null ? "default" : totals.hitRate >= 0.85 ? "good" : totals.hitRate >= 0.7 ? "warn" : "bad"}
        />
      </div>

      {data.insights.length > 0 && (
        <Link
          href={`/reports/insights${r}`}
          className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 transition active:scale-[0.99] dark:border-amber-900/60 dark:bg-amber-950/30"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300" aria-hidden>
            <Icon d="M12 3a6 6 0 0 0-3.5 10.9V16a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-2.1A6 6 0 0 0 12 3ZM10 20h4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{data.insights[0].title}</span>
            <span className="block text-xs text-zinc-600 dark:text-zinc-400">
              {data.insights.length} {data.insights.length === 1 ? "insight" : "insights"}
              {badInsights > 0 && ` · ${badInsights} to fix`} · see all
            </span>
          </span>
          <span className="text-zinc-400" aria-hidden>
            ›
          </span>
        </Link>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Spending</h2>
        <div className="grid gap-2.5 lg:grid-cols-2">
          <ReportCard
            href={`/reports/categories${r}`}
            icon="M4 6h16M4 12h10M4 18h6"
            title="Where the money goes"
            preview={
              top ? (
                <>
                  <b>{top.name}</b> is the biggest at {percent(top.totalSpent / (totals.expense || 1))} of spending
                </>
              ) : (
                "No spending logged yet"
              )
            }
          />
          <ReportCard
            href={`/reports/overspending${r}`}
            icon="M12 9v4m0 4h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"
            title="Where you overspend"
            tone={worst ? "bad" : "good"}
            preview={
              worst ? (
                <>
                  <b>{worst.name}</b> went over in {worst.cutoffsOver} of {worst.cutoffsBudgeted} cutoffs
                </>
              ) : (
                "No category went over budget"
              )
            }
          />
          <ReportCard
            href={`/reports/compare${r}`}
            icon="M7 17V9m5 8V5m5 12v-4"
            title="This week vs last week"
            tone={week?.change != null ? (week.change > 0.1 ? "bad" : week.change < -0.05 ? "good" : undefined) : undefined}
            preview={
              week ? (
                week.change === null ? (
                  <>
                    <Money value={week.current} /> so far this week
                  </>
                ) : (
                  <>
                    {week.change > 0 ? "▲" : "▼"} {percent(Math.abs(week.change))} {week.change > 0 ? "more" : "less"} than the
                    same days last week
                  </>
                )
              ) : (
                "Week, cutoff and month comparisons"
              )
            }
          />
          <ReportCard
            href={`/reports/habits${r}`}
            icon="M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
            title="Spending habits"
            preview={
              busiest && busiest.total > 0 ? (
                <>
                  You spend the most on <b>{busiest.day}s</b>
                  {data.frontLoading && <> · {percent(data.frontLoading.share)} in the first days of a cutoff</>}
                </>
              ) : (
                "Busiest days and timing"
              )
            }
          />
          <ReportCard
            href={`/reports/expenses${r}`}
            icon="M3 7h18M3 12h18M3 17h12"
            title="Biggest & frequent expenses"
            preview={
              biggest ? (
                <>
                  Biggest: <b>{biggest.note ?? biggest.category ?? "Expense"}</b> · <Money value={biggest.amount} />
                </>
              ) : (
                "No expenses yet"
              )
            }
          />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Money in &amp; out</h2>
        <div className="grid gap-2.5 lg:grid-cols-2">
          <ReportCard
            href={`/reports/cash-flow${r}`}
            icon="M3 17l6-6 4 4 8-8M14 7h7v7"
            title="Cash flow"
            tone={lastMonth && lastMonth.leftOver < 0 ? "bad" : undefined}
            preview={
              lastMonth ? (
                <>
                  {lastMonth.label}: income <Money value={lastMonth.income} /> · spent <Money value={lastMonth.expense} />
                </>
              ) : (
                "Income vs spending per month"
              )
            }
          />
          <ReportCard
            href={`/reports/savings${r}`}
            icon="M12 3v18M17 7.5C17 5.6 14.8 4 12 4S7 5.6 7 7.5 9.2 11 12 11s5 1.6 5 3.5S14.8 18 12 18s-5-1.6-5-3.5"
            title="Savings goals"
            tone="good"
            preview={
              <>
                <Money value={savedTotal} /> saved across {data.savings.length} {data.savings.length === 1 ? "fund" : "funds"}
              </>
            }
          />
          <ReportCard
            href={`/reports/loans${r}`}
            icon="M4 7h16v10H4zM4 11h16"
            title="Loans & bills"
            tone={data.loans.overdue.length > 0 ? "bad" : undefined}
            preview={
              data.loans.overdue.length > 0 ? (
                <>{data.loans.overdue.length} overdue</>
              ) : (
                <>
                  {data.loans.paidCount} of {data.loans.dueCount} paid
                  {data.loans.paidLateCount > 0 && ` · ${data.loans.paidLateCount} late`}
                </>
              )
            }
          />
          <ReportCard
            href="/reports/ledger"
            icon="M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4"
            title="Ledger"
            preview="Every incoming and outgoing transaction, by date range"
          />
        </div>
      </section>

      <p className="text-center text-[0.6875rem] text-zinc-400">
        Budget comparisons use each category&apos;s current targets. Week, cutoff and month comparisons use the same number
        of days so far.
      </p>
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem]">
      <path d={d} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ReportCard({
  href,
  icon,
  title,
  preview,
  tone,
}: {
  href: string;
  icon: string;
  title: string;
  preview: ReactNode;
  tone?: "good" | "bad";
}) {
  const iconTone =
    tone === "bad"
      ? "bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400"
      : tone === "good"
      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
      : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300";
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 shadow-sm transition hover:border-zinc-300 active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTone}`} aria-hidden>
        <Icon d={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs leading-snug text-zinc-500 dark:text-zinc-400 [&_b]:font-semibold [&_b]:text-zinc-800 dark:[&_b]:text-zinc-200">
          {preview}
        </span>
      </span>
      <span className="text-lg text-zinc-300 dark:text-zinc-600" aria-hidden>
        ›
      </span>
    </Link>
  );
}
