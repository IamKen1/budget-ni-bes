import Link from "next/link";
import { getReportData, parseReportRange, REPORT_RANGES } from "@/lib/reports";
import { ReportsLedger } from "@/components/reports/Ledger";
import { ComparisonCards, WeeklyTrend } from "@/components/reports/Comparisons";
import { BudgetHeatmap, InsightsList, OverspendRanking } from "@/components/reports/Budget";
import { CashFlow } from "@/components/reports/CashFlow";
import { FrequentExpenses, LoansReport, SavingsReport, SpendingPatterns, TopExpenses } from "@/components/reports/Habits";
import { Money, StatTile, percent } from "@/components/reports/ui";

type Search = { tab?: string; range?: string; from?: string; to?: string; all?: string };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  // Old links (/reports?from=…) were the ledger — keep them landing there.
  const tab = params.tab === "ledger" || params.from || params.to || params.all ? "ledger" : "insights";
  const range = parseReportRange(params.range);

  return (
    <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-6xl lg:px-8 lg:pt-6">
      <header className="flex flex-col gap-3 pt-2 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link
            href="/"
            className="mb-1 hidden text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 lg:inline-block"
          >
            ← Dashboard
          </Link>
          <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">Reports</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {tab === "insights" ? "Where the money goes, and where you go over" : "Every incoming and outgoing transaction"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex gap-0.5 rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-900" aria-label="Report view">
            {(
              [
                { key: "insights", label: "Insights", href: `/reports?range=${range}` },
                { key: "ledger", label: "Ledger", href: "/reports?tab=ledger" },
              ] as const
            ).map((t) => (
              <Link
                key={t.key}
                href={t.href}
                aria-current={tab === t.key ? "page" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  tab === t.key
                    ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>

          {tab === "insights" && (
            <nav className="flex gap-0.5 rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-900" aria-label="Period">
              {REPORT_RANGES.map((r) => (
                <Link
                  key={r}
                  href={`/reports?range=${r}`}
                  aria-current={range === r ? "page" : undefined}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    range === r
                      ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  {r === 12 ? "1 year" : `${r} months`}
                </Link>
              ))}
            </nav>
          )}
        </div>
      </header>

      {tab === "ledger" ? (
        <ReportsLedger from={params.from} to={params.to} all={params.all} />
      ) : (
        <Insights range={range} />
      )}
    </div>
  );
}

async function Insights({ range }: { range: ReturnType<typeof parseReportRange> }) {
  const data = await getReportData(range);
  const { totals } = data;

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <p className="-mt-2 text-xs text-zinc-400">{data.rangeLabel}</p>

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
          sub={
            totals.hitRate === null ? (
              "No completed cutoffs yet"
            ) : (
              <>
                {totals.overCells} over · <Money value={totals.totalOverspend} /> total
              </>
            )
          }
          tone={totals.hitRate === null ? "default" : totals.hitRate >= 0.85 ? "good" : totals.hitRate >= 0.7 ? "warn" : "bad"}
        />
      </div>

      <ComparisonCards comparisons={data.comparisons} />

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <WeeklyTrend weeks={data.weeklyTrend} />
        <SpendingPatterns weekdays={data.weekdays} frontLoading={data.frontLoading} avgDaily={totals.avgDailyExpense} />
      </div>

      <InsightsList insights={data.insights} />

      <OverspendRanking categories={data.categories} cutoffs={data.cutoffs} />

      <BudgetHeatmap categories={data.categories} cutoffs={data.cutoffs} />

      <CashFlow months={data.months} />

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <TopExpenses items={data.topExpenses} />
        <FrequentExpenses items={data.frequent} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <SavingsReport funds={data.savings} />
        <LoansReport loans={data.loans} />
      </div>

      <p className="text-center text-[0.6875rem] text-zinc-400">
        Budget comparisons use each category&apos;s current targets. Week, cutoff and month comparisons use the same
        number of days so far.
      </p>
    </div>
  );
}
