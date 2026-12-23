"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import dayjs from "dayjs";
import { advanceCutoff, cancelCutoffAdvance } from "@/lib/actions/cutoff";

type Advance = { id: string; boundary: string; startsOn: string; label: string };

export function AdvanceCutoffForm({
  nextCutoffLabel,
  current,
  advances,
}: {
  nextCutoffLabel: string;
  /** The cutoff in effect now, shown at the top of the card. */
  current?: { label: string; range: string; advanced: boolean };
  advances: Advance[];
}) {
  const [date, setDate] = useState(() => dayjs().format("YYYY-MM-DD"));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        {current && (
          <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
            <div className="min-w-0">
              <p className="text-[0.6875rem] font-medium text-zinc-400">Current cutoff</p>
              <p className="truncate text-base font-bold tracking-tight">{current.label}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{current.range}</span>
              {current.advanced && (
                <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[0.625rem] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                  Started early
                </span>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-3 p-4">
          <div>
            <p className="text-sm font-medium">Salary came in early?</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Start the next cutoff ({nextCutoffLabel.replace("-", "–")}) on the day salary landed. Everything from
              that day on counts toward the new cutoff.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-[2.375rem] min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
            />
            <button
              type="button"
              disabled={isPending || !date}
              onClick={() => {
                setError(null);
                setDone(null);
                startTransition(async () => {
                  const result = await advanceCutoff(date);
                  if (result.error) setError(result.error);
                  else {
                    setDone(`${result.label?.replace("-", "–")} now starts ${dayjs(date).format("MMM D")}.`);
                    router.refresh();
                  }
                });
              }}
              className="h-[2.375rem] flex-shrink-0 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-50"
            >
              {isPending ? "Saving…" : "Start early"}
            </button>
          </div>
          {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          {done && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{done}</p>}
        </div>
      </div>

      {advances.length > 0 && (
        <div>
          <p className="px-1 pb-1.5 text-[0.6875rem] font-medium text-zinc-400 dark:text-zinc-500">Early starts</p>
        <ul className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {advances.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 last:border-b-0 dark:border-zinc-800"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{a.label.replace("-", "–")}</p>
                <p className="text-[0.6875rem] text-zinc-400">
                  Started {dayjs(a.startsOn).format("MMM D")} instead of {dayjs(a.boundary).format("MMM D")}
                </p>
              </div>
              <button
                type="button"
                disabled={isPending}
                onClick={() =>
                  startTransition(async () => {
                    await cancelCutoffAdvance(a.id);
                    router.refresh();
                  })
                }
                className="flex-shrink-0 rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-600 transition active:scale-95 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300"
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
        </div>
      )}
    </div>
  );
}
