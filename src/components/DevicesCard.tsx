"use client";

import { useState, useTransition } from "react";
import { revokeDevice } from "@/lib/actions/devices";

export type DeviceRow = {
  id: string;
  name: string;
  paired: string;
  lastSeen: string | null;
};

export function DevicesCard({ rows }: { rows: DeviceRow[] }) {
  const [pending, startTransition] = useTransition();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      {rows.length === 0 && (
        <p className="px-4 py-3.5 text-xs text-zinc-400">No phones paired yet. Install the app above, then pair it with the passcode.</p>
      )}
      <ul>
        {rows.map((d) => (
          <li
            key={d.id}
            className="flex items-center gap-3 border-b border-zinc-100 px-4 py-3 last:border-b-0 dark:border-zinc-800"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem]" aria-hidden>
                <path
                  d="M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5ZM11 18.5h2"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{d.name}</p>
              <p className="text-[0.6875rem] text-zinc-400">
                Paired {d.paired}
                {d.lastSeen && ` · Last synced ${d.lastSeen}`}
              </p>
            </div>
            {confirmId === d.id ? (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmId(null)}
                  className="rounded-full px-2 py-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await revokeDevice(d.id);
                      setError(result.error ?? null);
                      setConfirmId(null);
                    })
                  }
                  className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-50"
                >
                  {pending ? "Removing…" : "Remove"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmId(d.id)}
                className="shrink-0 rounded-full bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 transition active:scale-95 dark:bg-red-950/40 dark:text-red-400"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="border-t border-zinc-100 px-4 py-2 text-xs text-red-600 dark:border-zinc-800">{error}</p>}
    </div>
  );
}
