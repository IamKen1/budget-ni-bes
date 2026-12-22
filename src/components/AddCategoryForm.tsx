"use client";

import { useRef, useState, useTransition } from "react";
import type { CategoryKind } from "@/generated/prisma/client";
import { createCategory } from "@/lib/actions/categories";
import { useUndoToast } from "@/components/ToastContext";

const inputClass =
  "w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-950";

export function AddCategoryForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<CategoryKind>("EXPENSE");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { showUndo } = useUndoToast();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-2xl border border-dashed border-zinc-300 py-3 text-sm font-medium text-zinc-500 transition active:scale-[0.98] dark:border-zinc-700 dark:text-zinc-400"
      >
        + Add category
      </button>
    );
  }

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
            const result = await createCategory(formData);
            if (result.error) {
              // Keep the form open with what they typed so they can fix it.
              setError(result.error);
              return;
            }
            if (result.activityId) showUndo(result.activityId, "Category added");
            formRef.current?.reset();
            setKind("EXPENSE");
            setOpen(false);
          } catch {
            setError("Couldn't save — check your connection and try again.");
          }
        });
      }}
      className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex gap-0.5 rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-950">
        {(["EXPENSE", "SAVINGS"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`flex-1 rounded-full py-1.5 text-xs font-medium transition ${
              kind === k
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-500 dark:text-zinc-400"
            }`}
          >
            {k === "EXPENSE" ? "Expense" : "Savings fund"}
          </button>
        ))}
      </div>
      <input type="hidden" name="kind" value={kind} />
      <input type="text" name="name" placeholder="Category name" required maxLength={60} autoFocus className={inputClass} />
      <div className="flex gap-3">
        <input
          type="number"
          name="monthlyTarget"
          placeholder="Monthly target"
          min="0"
          step="0.01"
          inputMode="decimal"
          className={inputClass}
        />
        {kind === "SAVINGS" && (
          <input
            type="number"
            name="goalTarget"
            placeholder="Overall goal"
            min="0"
            step="0.01"
            inputMode="decimal"
            className={inputClass}
          />
        )}
      </div>
      {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen(false);
          }}
          className="rounded-xl px-4 py-2.5 text-sm font-medium text-zinc-500 transition active:scale-[0.98] dark:text-zinc-400"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isPending}
          className="flex-1 rounded-xl bg-zinc-900 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {isPending ? "Saving…" : `Add ${kind === "EXPENSE" ? "expense category" : "savings fund"}`}
        </button>
      </div>
    </form>
  );
}
