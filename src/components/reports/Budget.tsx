import Link from "next/link";
import type { CategoryCell, CategoryReport, Insight, ReportCutoff } from "@/lib/reports";
import { Card, Empty, Money, Tip, percent } from "@/components/reports/ui";

const TONE: Record<Insight["tone"], { icon: string; label: string; ring: string; iconClass: string }> = {
  bad: {
    icon: "!",
    label: "Needs attention",
    ring: "border-red-200 dark:border-red-900/60",
    iconClass: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  },
  warn: {
    icon: "!",
    label: "Watch",
    ring: "border-amber-200 dark:border-amber-900/60",
    iconClass: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
  },
  good: {
    icon: "✓",
    label: "Good",
    ring: "border-emerald-200 dark:border-emerald-900/60",
    iconClass: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
  },
  info: {
    icon: "i",
    label: "Note",
    ring: "border-zinc-200 dark:border-zinc-800",
    iconClass: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

export function InsightsList({ insights }: { insights: Insight[] }) {
  if (insights.length === 0) {
    return (
      <Card title="Key insights">
        <Empty>Not enough data yet — log a few weeks of transactions to see insights.</Empty>
      </Card>
    );
  }
  return (
    <Card title="Key insights" subtitle="What stands out in this period">
      <ul className="grid gap-2 lg:grid-cols-2">
        {insights.map((i) => {
          const t = TONE[i.tone];
          return (
            <li key={i.title} className={`flex gap-3 rounded-xl border p-3 ${t.ring}`}>
              <span
                aria-label={t.label}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${t.iconClass}`}
              >
                {t.icon}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium leading-snug">{i.title}</p>
                <p className="mt-0.5 text-xs leading-snug text-zinc-500 dark:text-zinc-400">{i.detail}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const CELL: Record<CategoryCell["status"], { cls: string; label: string }> = {
  over: { cls: "bg-red-500 text-white dark:bg-red-600", label: "Over budget" },
  near: { cls: "bg-amber-300 text-amber-950 dark:bg-amber-500 dark:text-amber-950", label: "Near limit (85%+)" },
  ok: { cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300", label: "Within budget" },
  unbudgeted: {
    cls: "border border-dashed border-zinc-300 text-zinc-500 dark:border-zinc-600 dark:text-zinc-400",
    label: "Spent, no target",
  },
  none: { cls: "text-zinc-300 dark:text-zinc-700", label: "No target, no spending" },
};

function cellText(c: CategoryCell) {
  if (c.status === "none") return "·";
  if (c.ratio === null) return "—";
  return percent(c.ratio);
}

/** Ranked answer to "where do we always go over?" */
export function OverspendRanking({
  categories,
  cutoffs,
}: {
  categories: CategoryReport[];
  cutoffs: ReportCutoff[];
}) {
  const ranked = categories
    .filter((c) => c.cutoffsOver > 0 || c.current?.status === "over")
    .sort((a, b) => b.overRate - a.overRate || b.cutoffsOver - a.cutoffsOver || b.totalOverspend - a.totalOverspend);
  const completed = cutoffs.filter((c) => c.complete).length;

  return (
    <Card
      title="Where you overspend"
      subtitle={`Ranked by how often each category went over, across ${completed} completed ${
        completed === 1 ? "cutoff" : "cutoffs"
      }`}
    >
      {ranked.length === 0 ? (
        <Empty>No category went over budget in this period. Nice work!</Empty>
      ) : (
        <ol className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {ranked.map((c, idx) => (
            <li key={c.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:gap-4">
              <div className="flex min-w-0 items-start gap-3 lg:w-64 lg:shrink-0">
                <span className="mt-0.5 w-5 shrink-0 text-right text-xs font-semibold text-zinc-400">{idx + 1}</span>
                <div className="min-w-0">
                  <Link
                    href={`/transactions?categoryId=${c.id}`}
                    className="block truncate text-sm font-medium hover:underline"
                  >
                    {c.name}
                    {c.archived && <span className="ml-1 text-[0.6875rem] text-zinc-400">(archived)</span>}
                  </Link>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Over in{" "}
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {c.cutoffsOver} of {c.cutoffsBudgeted}
                    </span>{" "}
                    cutoffs
                    {c.streak >= 2 && <> · {c.streak} in a row</>}
                  </p>
                </div>
              </div>

              {/* One mark per cutoff, oldest → newest */}
              <div className="flex flex-wrap items-center gap-1 pl-8 lg:flex-1 lg:pl-0">
                {c.cells.map((cell, i) => (
                  <Tip
                    key={cutoffs[i].key}
                    tip={
                      <>
                        {cutoffs[i].label}
                        {!cutoffs[i].complete && " (in progress)"}: <Money value={cell.spent} />
                        {cell.target > 0 && (
                          <>
                            {" "}
                            of <Money value={cell.target} />
                          </>
                        )}{" "}
                        — {CELL[cell.status].label}
                      </>
                    }
                  >
                    <span
                      className={`block h-3.5 w-3.5 rounded-[4px] ${CELL[cell.status].cls} ${
                        cutoffs[i].complete ? "" : "ring-2 ring-zinc-400 ring-offset-1 ring-offset-white dark:ring-offset-zinc-900"
                      }`}
                    />
                  </Tip>
                ))}
              </div>

              <div className="flex items-center justify-between gap-4 pl-8 text-xs lg:w-72 lg:shrink-0 lg:justify-end lg:pl-0">
                <div className="lg:text-right">
                  <p className="text-zinc-400">Total over</p>
                  <p className="font-semibold tabular-nums text-red-600 dark:text-red-400">
                    <Money value={c.totalOverspend} />
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-zinc-400">Avg spent / month</p>
                  <p className="font-semibold tabular-nums">
                    <Money value={c.avgPerMonth} />
                    <span className="font-normal text-zinc-400">
                      {" "}
                      / <Money value={c.monthlyTarget} />
                    </span>
                  </p>
                  {c.suggestedTarget && (
                    <p className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
                      Realistic target: <Money value={c.suggestedTarget} />
                    </p>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <HeatLegend />
    </Card>
  );
}

function HeatLegend() {
  return (
    <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
      {(["over", "near", "ok", "unbudgeted"] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
          <span className={`h-3 w-3 rounded-[3px] ${CELL[s].cls}`} />
          {CELL[s].label}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
        <span className="h-3 w-3 rounded-[3px] bg-zinc-100 ring-2 ring-zinc-400 ring-offset-1 ring-offset-white dark:bg-zinc-800 dark:ring-offset-zinc-900" />
        Current cutoff (in progress)
      </span>
    </div>
  );
}

/** Every expense category × every cutoff, as % of that cutoff's target. */
export function BudgetHeatmap({ categories, cutoffs }: { categories: CategoryReport[]; cutoffs: ReportCutoff[] }) {
  const rows = categories.filter((c) => c.cells.some((cell) => cell.status !== "none"));
  if (rows.length === 0) {
    return (
      <Card title="Budget by cutoff">
        <Empty>No expense categories with spending in this period.</Empty>
      </Card>
    );
  }
  return (
    <Card
      title="Budget by cutoff"
      subtitle="How much of each cutoff's target was used. Swipe sideways on mobile."
    >
      <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
        <table className="w-full border-separate border-spacing-[2px] text-[0.6875rem]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-white pr-2 text-left font-medium text-zinc-400 dark:bg-zinc-900">
                Category
              </th>
              {cutoffs.map((c) => (
                <th key={c.key} className="min-w-12 px-0.5 text-center font-medium whitespace-nowrap text-zinc-400">
                  {c.shortLabel}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-[9rem] truncate bg-white pr-2 text-left font-medium dark:bg-zinc-900"
                >
                  {r.name}
                </th>
                {r.cells.map((cell, i) => (
                  <td key={cutoffs[i].key} className="p-0">
                    <Tip
                      className="block"
                      tip={
                        <>
                          {r.name}, {cutoffs[i].label}: <Money value={cell.spent} />
                          {cell.target > 0 ? (
                            <>
                              {" "}
                              of <Money value={cell.target} />
                            </>
                          ) : (
                            " (no target)"
                          )}
                        </>
                      }
                    >
                      <span
                        className={`flex h-7 items-center justify-center rounded-[4px] font-semibold tabular-nums ${
                          CELL[cell.status].cls
                        } ${cutoffs[i].complete ? "" : "opacity-70"}`}
                      >
                        {cellText(cell)}
                      </span>
                    </Tip>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <HeatLegend />
    </Card>
  );
}
