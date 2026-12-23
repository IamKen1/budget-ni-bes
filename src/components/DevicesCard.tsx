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
        <p className="p-4 text-sm text-zinc-400">No phones paired yet. Pair one from the Budget ni Bes Android app.</p>
      )}
      <ul>
        {rows.map((d) => (
          <li
            key={d.id}
            className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3 last:border-b-0 dark:border-zinc-800"
          >
            <div className="min-w-0">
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
                  className="text-xs font-medium text-zinc-500"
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
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  {pending ? "Removing…" : "Remove"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmId(d.id)}
                className="shrink-0 text-xs font-medium text-red-600 dark:text-red-400"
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
