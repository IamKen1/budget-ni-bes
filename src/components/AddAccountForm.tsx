"use client";

import { useRef, useState, useTransition } from "react";
import { createAccount } from "@/lib/actions/accounts";
import { useUndoToast } from "@/components/ToastContext";

const inputClass =
  "w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950";

export function AddAccountForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { showUndo } = useUndoToast();

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        // onSubmit, not action: React resets an action form as soon as it
        // runs, which would wipe what they typed when the save fails.
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          try {
            const result = await createAccount(formData);
            if (result.error) {
              setError(result.error);
              return;
            }
            if (result.activityId) showUndo(result.activityId, "Account added");
            formRef.current?.reset();
          } catch {
            setError("Couldn't save — check your connection and try again.");
          }
        });
      }}
      className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <p className="text-sm font-semibold">Add Account</p>
      <input type="text" name="name" placeholder="Account name" required maxLength={60} className={inputClass} />
      <div className="flex gap-3">
        <select name="type" required defaultValue="BANK" className={inputClass}>
          <option value="BANK">Bank</option>
          <option value="CASH">Cash</option>
          <option value="EWALLET">E-Wallet</option>
        </select>
        <input
          type="number"
          name="openingBalance"
          placeholder="Current balance (optional)"
          title="Money already in this account before you started tracking it here — doesn't count as income."
          min="0"
          step="0.01"
          inputMode="decimal"
          className={inputClass}
        />
      </div>
      {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-xl bg-zinc-900 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
      >
        {isPending ? "Saving…" : "Add Account"}
      </button>
    </form>
  );
}
