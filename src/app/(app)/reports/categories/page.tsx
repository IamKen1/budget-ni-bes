import Link from "next/link";
import { getReportData, parseReportRange } from "@/lib/reports";
import { ReportShell } from "@/components/reports/ReportShell";
import { Card, Money, StatTile, percent } from "@/components/reports/ui";

export default async function CategoryBreakdownPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const range = parseReportRange((await searchParams).range);
  const data = await getReportData(range);
  const total = data.totals.expense;

  const ranked = data.categories.filter((c) => c.totalSpent > 0).sort((a, b) => b.totalSpent - a.totalSpent);
  const categorized = ranked.reduce((s, c) => s + c.totalSpent, 0);
  const other = Math.max(0, total - categorized);
  const max = ranked[0]?.totalSpent ?? 0;
  const top3 = ranked.slice(0, 3).reduce((s, c) => s + c.totalSpent, 0);

  return (
    <ReportShell
      title="Where the money goes"
      subtitle={
        <>
          Every category ranked by how much went to it. Tap one for its details.
          <span className="block text-xs text-zinc-400">{data.rangeLabel}</span>
        </>
      }
      range={range}
      rangePath="/reports/categories"
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Total spent" value={<Money value={total} />} sub={`${ranked.length} categories`} />
        <StatTile
          label="Top 3 categories"
          value={total > 0 ? percent(top3 / total) : "—"}
          sub={ranked.slice(0, 3).map((c) => c.name).join(", ") || "—"}
        />
        <div className="col-span-2 lg:col-span-1 [&>*]:h-full">
        <StatTile
          label="Avg per month"
          value={<Money value={data.totals.avgMonthlyExpense} />}
          sub={
            <>
              <Money value={data.totals.avgDailyExpense} /> / day
            </>
          }
        />
        </div>
      </div>

      <Card title="Categories by spending" subtitle="Share of all spending in this period">
        {ranked.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-400">No spending logged in this period.</p>
        ) : (
          <ol className="flex flex-col">
            {ranked.map((c, i) => {
              const share = total > 0 ? c.totalSpent / total : 0;
              return (
                <li key={c.id} className="border-b border-zinc-100 last:border-b-0 dark:border-zinc-800">
                  <Link
                    href={`/reports/categories/${c.id}?range=${range}`}
                    className="flex items-center gap-3 py-2.5 transition hover:bg-zinc-50 active:bg-zinc-50 dark:hover:bg-zinc-800/40 dark:active:bg-zinc-800/40 lg:-mx-2 lg:rounded-lg lg:px-2"
                  >
                    <span className="w-5 shrink-0 text-right text-xs font-semibold text-zinc-400">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium">
                          {c.name}
                          {c.archived && <span className="ml-1 text-xs text-zinc-400">(archived)</span>}
                        </span>
                        <Money value={c.totalSpent} className="shrink-0 text-sm font-semibold tabular-nums" />
                      </span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" aria-hidden>
                        <span
                          className="block h-full rounded-full bg-[#257de0] dark:bg-[#338ced]"
                          style={{ width: `${Math.max(2, (c.totalSpent / (max || 1)) * 100)}%` }}
                        />
                      </span>
                      <span className="mt-1 flex justify-between gap-2 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
                        <span>
                          {percent(share)} of spending · <Money value={c.avgPerMonth} /> / month
                        </span>
                        {c.cutoffsOver > 0 && (
                          <span className="shrink-0 font-semibold text-red-600 dark:text-red-400">
                            Over {c.cutoffsOver}× of {c.cutoffsBudgeted}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="text-zinc-300 dark:text-zinc-600" aria-hidden>
                      ›
                    </span>
                  </Link>
                </li>
              );
            })}
            {other > 0.5 && (
              <li className="flex items-center gap-3 py-2.5 text-sm text-zinc-500 dark:text-zinc-400">
                <span className="w-5" />
                <span className="flex-1">No category</span>
                <Money value={other} className="font-semibold tabular-nums" />
                <span className="w-2" />
              </li>
            )}
          </ol>
        )}
      </Card>
    </ReportShell>
  );
}
