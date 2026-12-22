import type { ReportMonth } from "@/lib/reports";
import { Card, Empty, LegendItem, Money, SERIES, Tip, percent } from "@/components/reports/ui";

const FLOW = [
  { key: "income", label: "Income", color: SERIES.blue.bg },
  { key: "expense", label: "Expenses", color: SERIES.orange.bg },
  { key: "netSaved", label: "Saved", color: SERIES.aqua.bg },
] as const;

export function CashFlow({ months }: { months: ReportMonth[] }) {
  const max = Math.max(...months.flatMap((m) => [m.income, m.expense, Math.max(0, m.netSaved)]), 1);
  const hasData = months.some((m) => m.income || m.expense || m.netSaved);

  return (
    <Card title="Monthly cash flow" subtitle="Income vs expenses vs net savings, per month">
      {!hasData ? (
        <Empty>No income or expenses in this period.</Empty>
      ) : (
        <>
          <div className="flex h-44 items-end gap-2 border-b border-zinc-200 dark:border-zinc-800 lg:gap-4">
            {months.map((m) => (
              <div key={m.key} className="flex h-full flex-1 items-end justify-center gap-0.5">
                {FLOW.map((f) => {
                  const v = m[f.key];
                  return (
                    <Tip
                      key={f.key}
                      className="flex h-full max-w-5 flex-1 items-end"
                      tip={
                        <>
                          {m.label} · {f.label}: <Money value={v} />
                          {!m.complete && " (so far)"}
                        </>
                      }
                    >
                      <span
                        className={`block w-full rounded-t ${f.color}`}
                        style={{ height: `${Math.max((Math.max(0, v) / max) * 100, v > 0 ? 1.5 : 0)}%` }}
                      />
                    </Tip>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-2 lg:gap-4">
            {months.map((m) => (
              <span key={m.key} className="flex-1 text-center text-[0.625rem] text-zinc-400">
                {m.shortLabel}
                {!m.complete && "*"}
              </span>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {FLOW.map((f) => (
              <LegendItem key={f.key} color={f.color} label={f.label} />
            ))}
            <span className="text-[0.6875rem] text-zinc-400">* month in progress</span>
          </div>

          {/* Table view — the exact numbers behind the chart */}
          <div className="-mx-4 mt-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
            <table className="w-full min-w-[28rem] text-xs tabular-nums">
              <thead>
                <tr className="text-left text-zinc-400">
                  <th className="py-1.5 font-medium">Month</th>
                  <th className="py-1.5 text-right font-medium">Income</th>
                  <th className="py-1.5 text-right font-medium">Expenses</th>
                  <th className="py-1.5 text-right font-medium">Saved</th>
                  <th className="py-1.5 text-right font-medium">Left over</th>
                  <th className="py-1.5 text-right font-medium">Save rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {[...months].reverse().map((m) => (
                  <tr key={m.key}>
                    <td className="py-1.5 font-medium">
                      {m.shortLabel}
                      {!m.complete && <span className="text-zinc-400">*</span>}
                    </td>
                    <td className="py-1.5 text-right">
                      <Money value={m.income} />
                    </td>
                    <td className="py-1.5 text-right">
                      <Money value={m.expense} />
                    </td>
                    <td className="py-1.5 text-right">
                      <Money value={m.netSaved} />
                    </td>
                    <td
                      className={`py-1.5 text-right ${m.leftOver < 0 ? "font-semibold text-red-600 dark:text-red-400" : ""}`}
                    >
                      <Money value={m.leftOver} />
                    </td>
                    <td className="py-1.5 text-right">{m.savingsRate === null ? "—" : percent(m.savingsRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[0.6875rem] text-zinc-400">
            Left over = income − expenses − savings. Negative means that month was covered by money from before.
          </p>
        </>
      )}
    </Card>
  );
}
