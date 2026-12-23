"use client";

import { useState, useTransition } from "react";
import { recheckAiModels } from "@/lib/actions/ai-models";

export type AiModelRow = {
  provider: string;
  label: string;
  purpose: string;
  models: string[];
  checked: string;
  /** ISO time of `checked`, for clients that format it in their own time zone. */
  checkedAt: string;
  note: string | null;
  paused: number;
};

export function AiModelsCard({ rows }: { rows: AiModelRow[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      {rows.length === 0 && <p className="p-4 text-sm text-zinc-400">No models picked yet. They&apos;re found on the first chat.</p>}
      <ul>
        {rows.map((r) => (
          <li key={r.provider} className="border-b border-zinc-100 px-4 py-3 last:border-b-0 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.models.length > 0 ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              <p className="min-w-0 flex-1 truncate text-sm font-medium">
                {r.label} <span className="text-xs font-normal text-zinc-400">· {r.purpose}</span>
              </p>
            </div>
            <p className="mt-0.5 pl-3.5 text-[0.6875rem] text-zinc-400">Checked {r.checked}</p>
            {r.models.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5 pl-3.5">
                {r.models.map((m) => (
                  <span
                    key={m}
                    className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-mono text-[0.6875rem] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                  >
                    {m}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 pl-3.5 text-xs text-amber-600 dark:text-amber-400">No working model found.</p>
            )}
            {(r.note || r.paused > 0) && (
              <p className="mt-1.5 pl-3.5 text-[0.6875rem] leading-snug text-zinc-400">
                {[r.note, r.paused > 0 ? `${r.paused} paused for now (limit reached)` : null].filter(Boolean).join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-zinc-100 bg-zinc-50/60 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
        <p className="text-xs text-zinc-400">{error ?? "Re-check if Bes AI keeps failing."}</p>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await recheckAiModels();
              if (result.error) setError(result.error);
            })
          }
          className="shrink-0 rounded-full bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-700 transition active:scale-95 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-200"
        >
          {pending ? "Checking…" : "Re-check now"}
        </button>
      </div>
    </div>
  );
}
