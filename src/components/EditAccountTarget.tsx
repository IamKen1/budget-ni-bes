"use client";

import { useState, useTransition } from "react";
import { updateAccountTarget } from "@/lib/actions/accounts";
import { useUndoToast } from "@/components/ToastContext";

export function EditAccountTarget({
  accountId,
  monthlyTarget,
  openingBalance,
}: {
  accountId: string;
  monthlyTarget: number;
  openingBalance: number;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { showUndo } = useUndoToast();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-500 transition active:scale-95 dark:bg-zinc-800 dark:text-zinc-400"
      >
        {monthlyTarget > 0 ? "Edit target" : "Set monthly target"}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          try {
            const result = await updateAccountTarget(formData);
            if (result.error) {
              setError(result.error);
              return;
            }
            if (result.activityId) showUndo(result.activityId, "Target updated");
            setOpen(false);
          } catch {
            setError("Couldn't save — try again.");
          }
        });
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="id" value={accountId} />
      <input
        type="number"
        name="monthlyTarget"
        defaultValue={monthlyTarget}
        min="0"
        step="0.01"
        placeholder="Monthly target"
        className="w-28 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
      />
      <input
        type="number"
        name="openingBalance"
        defaultValue={openingBalance}
        min="0"
        step="0.01"
        placeholder="Opening balance"
        title="Starting balance for this account, e.g. money it already held before you started tracking it here — doesn't count as income for any period."
        className="w-28 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950"
      />
      <button
        type="submit"
        disabled={isPending}
        className="rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-50"
      >
        {isPending ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(false);
        }}
        className="text-xs text-zinc-400"
      >
        Cancel
      </button>
      {error && <p className="w-full text-xs text-red-500">{error}</p>}
    </form>
  );
}
