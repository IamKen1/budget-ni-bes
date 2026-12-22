"use client";

import { formatMoney } from "@/lib/format";
import { useBalanceVisibility } from "@/components/BalanceVisibilityContext";

/** Month-end balance for the last few months, drawn on the account's colored header. */
export function BalanceHistoryBars({ months }: { months: { label: string; value: number }[] }) {
  const { visible } = useBalanceVisibility();
  const max = Math.max(...months.map((m) => Math.abs(m.value)), 1);

  return (
    <div className="mt-4 flex h-16 items-end gap-1.5" role="img" aria-label="Month-end balance, last months">
      {months.map((m, i) => {
        const last = i === months.length - 1;
        const pct = visible ? Math.max(6, (Math.abs(m.value) / max) * 100) : 30;
        return (
          <div key={m.label + i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={visible ? `${m.label}: ${formatMoney(m.value)}` : m.label}>
            <span
              className={`w-full rounded-t-[5px] rounded-b-[2px] ${last ? "bg-white" : "bg-white/30"} ${m.value < 0 && visible ? "opacity-60" : ""}`}
              style={{ height: `calc(${pct}% - 14px)` }}
            />
            <span className="text-[0.59375rem] font-semibold text-white/70">{last ? "Now" : m.label}</span>
          </div>
        );
      })}
    </div>
  );
}
