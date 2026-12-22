import dayjs from "dayjs";
import type { PeriodComparison, WeekTotal } from "@/lib/reports";
import { Card, ChangeBadge, Empty, LegendItem, Money, SERIES, Tip } from "@/components/reports/ui";

export function ComparisonCards({ comparisons }: { comparisons: PeriodComparison[] }) {
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {comparisons.map((c) => (
        <ComparisonCard key={c.key} c={c} />
      ))}
    </div>
  );
}

function ComparisonCard({ c }: { c: PeriodComparison }) {
  const max = Math.max(c.current, c.previous, 1);
  const dayWord = c.days === 1 ? "day" : "days";
  return (
    <Card
      title={c.title}
      subtitle={`First ${c.days} ${dayWord} of each, so it's a fair comparison`}
      action={<ChangeBadge change={c.change} />}
    >
      <div className="flex flex-col gap-2.5">
        <BarRow label={c.currentLabel} value={c.current} max={max} color={SERIES.orange.bg} strong />
        <BarRow label={`${c.previousLabel} (same ${dayWord})`} value={c.previous} max={max} color="bg-zinc-300 dark:bg-zinc-600" />
        <p className="text-[0.6875rem] text-zinc-400">
          Whole {c.key === "week" ? "last week" : c.key === "cutoff" ? "last cutoff" : "last month"}:{" "}
          <Money value={c.previousFull} />
        </p>
      </div>

      {c.movers.length > 0 && (
        <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          <p className="mb-1.5 text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">What changed most</p>
          <ul className="flex flex-col gap-1">
            {c.movers.map((m) => (
              <li key={m.name} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{m.name}</span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    m.delta > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {m.delta > 0 ? "+" : "−"}
                  <Money value={Math.abs(m.delta)} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function BarRow({
  label,
  value,
  max,
  color,
  strong,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  strong?: boolean;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-zinc-500 dark:text-zinc-400">{label}</span>
        <span className={`shrink-0 tabular-nums ${strong ? "text-base font-semibold" : "font-medium"}`}>
          <Money value={value} />
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${(value / max) * 100}%` }} />
      </div>
    </div>
  );
}

export function WeeklyTrend({ weeks }: { weeks: WeekTotal[] }) {
  const max = Math.max(...weeks.map((w) => w.total), 1);
  const past = weeks.filter((w) => !w.current);
  const avg = past.length > 0 ? past.reduce((s, w) => s + w.total, 0) / past.length : 0;
  if (weeks.every((w) => w.total === 0)) {
    return (
      <Card title="Weekly spending">
        <Empty>No expenses in the last 8 weeks.</Empty>
      </Card>
    );
  }
  return (
    <Card
      title="Weekly spending"
      subtitle="Last 8 weeks, Monday to Sunday"
      action={
        <span className="flex items-center gap-1.5 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
          <span className="w-4 border-t border-dashed border-zinc-400" />
          7-week avg <Money value={avg} />
        </span>
      }
    >
      <div className="relative flex h-40 items-end gap-1.5 border-b border-zinc-200 dark:border-zinc-800">
        {avg > 0 && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-400 dark:border-zinc-500"
            style={{ bottom: `${(avg / max) * 100}%` }}
          />
        )}
        {weeks.map((w) => (
          <Tip
            key={w.start}
            className="flex h-full flex-1 items-end justify-center"
            tip={
              <>
                Week of {w.label}
                {w.current ? " (so far)" : ""}: <Money value={w.total} />
              </>
            }
          >
            <span
              className={`block w-full max-w-10 rounded-t ${SERIES.orange.bg} ${w.current ? "opacity-60" : ""}`}
              style={{ height: `${Math.max((w.total / max) * 100, w.total > 0 ? 2 : 0)}%` }}
            />
          </Tip>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {weeks.map((w) => (
          <span key={w.start} className="flex-1 truncate text-center text-[0.625rem] text-zinc-400">
            {w.current ? "This wk" : dayjs(w.start).format("MMM D")}
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-3">
        <LegendItem color={SERIES.orange.dot} label="Spent" />
        <LegendItem color={`${SERIES.orange.dot} opacity-60`} label="This week (in progress)" />
      </div>
    </Card>
  );
}
