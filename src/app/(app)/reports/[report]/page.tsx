import { notFound } from "next/navigation";
import { getReportData, parseReportRange } from "@/lib/reports";
import { ReportShell } from "@/components/reports/ReportShell";
import { ReportsLedger } from "@/components/reports/Ledger";
import { ComparisonCards, WeeklyTrend } from "@/components/reports/Comparisons";
import { BudgetHeatmap, InsightsList, OverspendRanking } from "@/components/reports/Budget";
import { CashFlow } from "@/components/reports/CashFlow";
import { FrequentExpenses, LoansReport, SavingsReport, SpendingPatterns, TopExpenses } from "@/components/reports/Habits";
import { Money, StatTile, percent } from "@/components/reports/ui";

const REPORTS = {
  overspending: { title: "Where you overspend", subtitle: "Which categories go over budget, how often, and by how much" },
  compare: { title: "Am I spending more?", subtitle: "This week, cutoff and month against the same days of the last one" },
  "cash-flow": { title: "Cash flow", subtitle: "Income, spending and savings, month by month" },
  habits: { title: "Spending habits", subtitle: "When during the week and the cutoff the money goes" },
  expenses: { title: "Biggest & frequent expenses", subtitle: "The largest single expenses and the ones that keep coming back" },
  savings: { title: "Savings goals", subtitle: "Deposits, withdrawals and progress toward each goal" },
  loans: { title: "Loans & bills", subtitle: "Payments due, paid on time, and overdue" },
  insights: { title: "Insights", subtitle: "What stands out in your spending, and what to do about it" },
  ledger: { title: "Ledger", subtitle: "Every incoming and outgoing transaction" },
} as const;

type Slug = keyof typeof REPORTS;

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<{ range?: string; from?: string; to?: string; all?: string }>;
}) {
  const { report } = await params;
  if (!(report in REPORTS)) notFound();
  const slug = report as Slug;
  const sp = await searchParams;
  const meta = REPORTS[slug];

  if (slug === "ledger") {
    return (
      <ReportShell title={meta.title} subtitle={meta.subtitle}>
        <ReportsLedger from={sp.from} to={sp.to} all={sp.all} />
      </ReportShell>
    );
  }

  const range = parseReportRange(sp.range);
  const data = await getReportData(range);
  const { totals } = data;
  const subtitle = (
    <>
      {meta.subtitle}
      <span className="block text-xs text-zinc-400">{data.rangeLabel}</span>
    </>
  );

  return (
    <ReportShell title={meta.title} subtitle={subtitle} range={range} rangePath={`/reports/${slug}`}>
      {slug === "overspending" && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatTile
              label="Budgets kept"
              value={totals.hitRate === null ? "—" : percent(totals.hitRate)}
              sub={`${totals.budgetedCells - totals.overCells} of ${totals.budgetedCells} category-cutoffs`}
              tone={totals.hitRate === null ? "default" : totals.hitRate >= 0.85 ? "good" : totals.hitRate >= 0.7 ? "warn" : "bad"}
            />
            <StatTile label="Total overspend" value={<Money value={totals.totalOverspend} />} sub={`${totals.overCells} times over`} tone={totals.overCells > 0 ? "bad" : "good"} />
            <div className="col-span-2 lg:col-span-1 [&>*]:h-full">
              <StatTile label="Spent with no budget" value={<Money value={totals.unbudgetedSpend} />} sub="Categories without a target" />
            </div>
          </div>
          <OverspendRanking categories={data.categories} cutoffs={data.cutoffs} />
          <BudgetHeatmap categories={data.categories} cutoffs={data.cutoffs} />
        </>
      )}

      {slug === "compare" && (
        <>
          <ComparisonCards comparisons={data.comparisons} />
          <WeeklyTrend weeks={data.weeklyTrend} />
        </>
      )}

      {slug === "cash-flow" && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Income" value={<Money value={totals.income} />} />
            <StatTile label="Spent" value={<Money value={totals.expense} />} />
            <StatTile
              label="Saved (net)"
              value={<Money value={totals.netSaved} />}
              sub={totals.savingsRate === null ? "No income logged" : `${percent(totals.savingsRate)} of income`}
              tone={totals.savingsRate !== null && totals.savingsRate < 0.1 ? "warn" : "default"}
            />
            <StatTile
              label="Avg spent / day"
              value={<Money value={totals.avgDailyExpense} />}
              sub={
                <>
                  <Money value={totals.avgMonthlyExpense} /> / month
                </>
              }
            />
          </div>
          <CashFlow months={data.months} />
        </>
      )}

      {slug === "habits" && (
        <SpendingPatterns weekdays={data.weekdays} frontLoading={data.frontLoading} avgDaily={totals.avgDailyExpense} />
      )}

      {slug === "expenses" && (
        <>
          <TopExpenses items={data.topExpenses} />
          <FrequentExpenses items={data.frequent} />
        </>
      )}

      {slug === "savings" && <SavingsReport funds={data.savings} />}

      {slug === "loans" && <LoansReport loans={data.loans} />}

      {slug === "insights" && <InsightsList insights={data.insights} />}
    </ReportShell>
  );
}
