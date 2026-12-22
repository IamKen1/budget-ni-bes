import Link from "next/link";
import { notFound } from "next/navigation";
import { getReportData, parseReportRange, type CategoryCell } from "@/lib/reports";
import { ReportShell } from "@/components/reports/ReportShell";
import { Card, Money, StatTile, percent } from "@/components/reports/ui";

const BAR: Record<CategoryCell["status"], string> = {
  over: "bg-red-500",
  near: "bg-amber-500",
  ok: "bg-[#257de0] dark:bg-[#338ced]",
  unbudgeted: "bg-zinc-400 dark:bg-zinc-500",
  none: "bg-zinc-200 dark:bg-zinc-700",
};

const STATUS_LABEL: Record<CategoryCell["status"], string> = {
  over: "Over",
  near: "Close",
  ok: "Within",
  unbudgeted: "No budget",
  none: "—",
};

export default async function CategoryReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const { id } = await params;
  const range = parseReportRange((await searchParams).range);
  const data = await getReportData(range);
  const c = data.categories.find((x) => x.id === id);
  if (!c) notFound();

  const total = data.totals.expense;
  const rank = [...data.categories].sort((a, b) => b.totalSpent - a.totalSpent).findIndex((x) => x.id === id) + 1;
  const points = data.cutoffs.map((cut, i) => ({ cut, cell: c.cells[i] })).filter((p) => p.cell);
  const max = Math.max(1, ...points.map((p) => Math.max(p.cell.spent, p.cell.target)));

  return (
    <ReportShell
      title={c.name}
      subtitle={
        <>
          #{rank} in spending · {total > 0 ? percent(c.totalSpent / total) : "0%"} of everything spent
          <span className="block text-xs text-zinc-400">{data.rangeLabel}</span>
        </>
      }
      range={range}
      rangePath={`/reports/categories/${id}`}
      backHref={`/reports/categories?range=${range}`}
      backLabel="Where the money goes"
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Spent" value={<Money value={c.totalSpent} />} sub={`in ${data.months.length} months`} />
        <StatTile label="Avg per month" value={<Money value={c.avgPerMonth} />} />
        <StatTile
          label="Budget per month"
          value={c.monthlyTarget > 0 ? <Money value={c.monthlyTarget} /> : "None"}
          sub={c.monthlyTarget > 0 ? (c.avgPerMonth > c.monthlyTarget ? "Average is above it" : "Average is within it") : "No target set"}
          tone={c.monthlyTarget > 0 ? (c.avgPerMonth > c.monthlyTarget ? "bad" : "good") : "default"}
        />
        <StatTile
          label="Times over"
          value={c.cutoffsBudgeted > 0 ? `${c.cutoffsOver} of ${c.cutoffsBudgeted}` : "—"}
          sub={c.totalOverspend > 0 ? <>by <Money value={c.totalOverspend} /> total</> : "completed cutoffs"}
          tone={c.cutoffsOver > 0 ? "bad" : c.cutoffsBudgeted > 0 ? "good" : "default"}
        />
      </div>

      {(c.streak >= 2 || c.suggestedTarget) && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm dark:border-red-900/60 dark:bg-red-950/30">
          {c.streak >= 2 && (
            <p className="font-semibold text-red-700 dark:text-red-300">Over budget {c.streak} cutoffs in a row.</p>
          )}
          {c.suggestedTarget && (
            <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
              It keeps going over, so the budget may be too low. A realistic budget would be about{" "}
              <Money value={c.suggestedTarget} className="font-semibold" /> a month.{" "}
              <Link href="/categories" className="font-semibold text-emerald-700 dark:text-emerald-400">
                Change budget ›
              </Link>
            </p>
          )}
          {c.worstOver && (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Worst: {c.worstOver.label}, over by <Money value={c.worstOver.amount} />
            </p>
          )}
        </div>
      )}

      <Card title="Spending per cutoff" subtitle="Bar = spent · line = budget for that cutoff">
        {points.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-400">No cutoffs in this period.</p>
        ) : (
          <>
            <div className="flex h-44 items-end gap-1" role="img" aria-label="Spending per cutoff compared to budget; the table below has the numbers">
              {points.map(({ cut, cell }) => (
                <div
                  key={cut.key}
                  className="relative flex h-full flex-1 flex-col justify-end"
                  title={`${cut.label}: spent ${Math.round(cell.spent).toLocaleString("en-PH")} of ${Math.round(cell.target).toLocaleString("en-PH")} pesos`}
                >
                  {cell.target > 0 && (
                    <span
                      className="absolute inset-x-0 z-10 border-t-2 border-dashed border-zinc-500 dark:border-zinc-300"
                      style={{ bottom: `${(cell.target / max) * 100}%` }}
                    />
                  )}
                  <span
                    className={`block rounded-t-[4px] ${BAR[cell.status]} ${cut.complete ? "" : "opacity-60"}`}
                    style={{ height: `${Math.max(cell.spent > 0 ? 1.5 : 0, (cell.spent / max) * 100)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1">
              {points.map(({ cut }) => (
                // Month name under each first-half bar; the second half sits beside it.
                <span key={cut.key} className="flex-1 overflow-visible whitespace-nowrap text-[0.625rem] text-zinc-400">
                  {cut.scope === "first-half" ? cut.shortLabel.split(" ")[0] : ""}
                </span>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
              <Legend className="bg-[#257de0] dark:bg-[#338ced]" label="Within budget" />
              <Legend className="bg-amber-500" label="Close (85%+)" />
              <Legend className="bg-red-500" label="Over" />
              <span className="flex items-center gap-1.5">
                <i className="w-3 border-t-2 border-dashed border-zinc-500 dark:border-zinc-300" /> Budget
              </span>
              <span>Faded = cutoff still running</span>
            </div>
          </>
        )}
      </Card>

      <Card title="Cutoff by cutoff">
        <div className="-mx-4 overflow-x-auto lg:mx-0">
          <table className="w-full min-w-[20rem] text-left text-xs tabular-nums">
            <thead className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold lg:px-2">Cutoff</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Spent</th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">Budget</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold lg:px-2">Of budget</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map(({ cut, cell }) => (
                <tr key={cut.key} className="border-t border-zinc-100 dark:border-zinc-800">
                  <th scope="row" className="px-4 py-2 font-medium lg:px-2">
                    <span className="whitespace-nowrap">{cut.shortLabel}</span>
                    {!cut.complete && <span className="ml-1 text-zinc-400">(now)</span>}
                  </th>
                  <td className="px-2 py-2 text-right">
                    <Money value={cell.spent} />
                  </td>
                  <td className="px-2 py-2 text-right text-zinc-500 dark:text-zinc-400">
                    {cell.target > 0 ? <Money value={cell.target} /> : "—"}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-2 text-right font-semibold lg:px-2 ${
                      cell.status === "over"
                        ? "text-red-600 dark:text-red-400"
                        : cell.status === "near"
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {cell.ratio !== null && cell.target > 0 ? percent(cell.ratio) : STATUS_LABEL[cell.status]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Link
        href={`/transactions?categoryId=${id}`}
        className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 text-center text-sm font-semibold text-emerald-700 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-emerald-400"
      >
        See all {c.name} transactions ›
      </Link>
    </ReportShell>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={`h-2.5 w-2.5 rounded-sm ${className}`} /> {label}
    </span>
  );
}
