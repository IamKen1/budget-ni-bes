"use client";

import { useState, useTransition } from "react";
import { checkAccountBalance, type BalanceCheckResult } from "@/lib/actions/accounts";
import { formatMoney } from "@/lib/format";
import { useUndoToast } from "@/components/ToastContext";

type Step =
  | { kind: "idle" }
  | { kind: "entering" }
  | { kind: "match" }
  | { kind: "mismatch"; real: number; appBalance: number; difference: number }
  | { kind: "adjusted"; difference: number };

/** Compare the app's balance with the real one from the bank or e-wallet app,
 * then either confirm it matches or post a "Balance adjustment". */
export function CheckBalance({
  accountId,
  accountName,
  lastCheckedLabel,
}: {
  accountId: string;
  accountName: string;
  /** e.g. "Dec 22", or null if never checked. */
  lastCheckedLabel: string | null;
}) {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { showUndo } = useUndoToast();

  function run(real: number, adjust: boolean) {
    setError(null);
    startTransition(async () => {
      let result: BalanceCheckResult;
      try {
        result = await checkAccountBalance(accountId, real, adjust);
      } catch {
        setError("Could not check the balance. Try again.");
        return;
      }
      if (result.status === "error") setError(result.message);
      else if (result.status === "match") setStep({ kind: "match" });
      else if (result.status === "mismatch")
        setStep({ kind: "mismatch", real, appBalance: result.appBalance, difference: result.difference });
      else {
        setStep({ kind: "adjusted", difference: result.difference });
        showUndo(result.activityId, "Balance adjusted");
      }
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const real = Number(value.replace(/[₱,\s]/g, ""));
    if (value.trim() === "" || !Number.isFinite(real)) {
      setError("Enter the balance as a number.");
      return;
    }
    run(real, false);
  }

  const card = "mx-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900";
  const primary =
    "rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition active:scale-95 disabled:opacity-60";
  const secondary =
    "rounded-full bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-700 transition active:scale-95 dark:bg-zinc-800 dark:text-zinc-200";

  if (step.kind === "idle") {
    return (
      <div className={`${card} flex items-center justify-between gap-3 py-3`}>
        <div className="min-w-0">
          <p className="text-sm font-semibold">Balance check</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {lastCheckedLabel ? `Last matched the real balance on ${lastCheckedLabel}` : "Not checked yet"}
          </p>
        </div>
        <button type="button" onClick={() => setStep({ kind: "entering" })} className={`${primary} shrink-0`}>
          Check balance
        </button>
      </div>
    );
  }

  if (step.kind === "entering") {
    return (
      <form onSubmit={submit} className={card}>
        <label htmlFor="real-balance" className="text-sm font-semibold">
          What does {accountName} show right now?
        </label>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Open your bank or e-wallet app and type the balance you see there.
        </p>
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-zinc-200 px-3 dark:border-zinc-700">
          <span className="text-zinc-400">₱</span>
          <input
            id="real-balance"
            inputMode="decimal"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0.00"
            className="min-w-0 flex-1 bg-transparent py-2.5 font-semibold tabular-nums outline-none"
          />
        </div>
        {error && <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={() => setStep({ kind: "idle" })} className={secondary}>
            Cancel
          </button>
          <button type="submit" disabled={isPending} className={primary}>
            {isPending ? "Checking…" : "Compare"}
          </button>
        </div>
      </form>
    );
  }

  if (step.kind === "match") {
    return (
      <div className={`${card} flex items-center gap-3`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" aria-hidden>
          <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
            <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Balance matches</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">The app and {accountName} agree. Saved as checked today.</p>
        </div>
        <button type="button" onClick={() => setStep({ kind: "idle" })} className={secondary}>
          Done
        </button>
      </div>
    );
  }

  if (step.kind === "adjusted") {
    return (
      <div className={`${card} flex items-center gap-3`}>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Balance adjusted</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Added a {step.difference > 0 ? "+" : "−"}
            {formatMoney(Math.abs(step.difference))} balance adjustment. It does not count as income or spending.
          </p>
        </div>
        <button type="button" onClick={() => setStep({ kind: "idle" })} className={secondary}>
          Done
        </button>
      </div>
    );
  }

  const higher = step.difference > 0;
  const diffText = formatMoney(Math.abs(step.difference));
  return (
    <div className={`${card} border-amber-300 dark:border-amber-800`}>
      <p className="text-sm font-semibold">Balances don’t match</p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-zinc-50 px-2 py-2 dark:bg-zinc-800/60">
          <p className="text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">In the app</p>
          <p className="text-sm font-semibold tabular-nums">{formatMoney(step.appBalance)}</p>
        </div>
        <div className="rounded-xl bg-zinc-50 px-2 py-2 dark:bg-zinc-800/60">
          <p className="text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">Real balance</p>
          <p className="text-sm font-semibold tabular-nums">{formatMoney(step.real)}</p>
        </div>
        <div className="rounded-xl bg-amber-50 px-2 py-2 dark:bg-amber-950/50">
          <p className="text-[0.6875rem] font-medium text-amber-700 dark:text-amber-400">Difference</p>
          <p className="text-sm font-semibold tabular-nums text-amber-800 dark:text-amber-300">
            {higher ? "+" : "−"}
            {diffText}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
        {higher
          ? `The real balance is ${diffText} higher. Maybe an income, refund or interest wasn’t logged, or an expense was logged twice.`
          : `The real balance is ${diffText} lower. Maybe an expense or a bank fee wasn’t logged.`}{" "}
        Look through the transactions below, or adjust the app to match.
      </p>
      {error && <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setStep({ kind: "idle" })} className={secondary}>
          I’ll look for it
        </button>
        <button type="button" disabled={isPending} onClick={() => run(step.real, true)} className={primary}>
          {isPending ? "Adjusting…" : `Adjust by ${higher ? "+" : "−"}${diffText}`}
        </button>
      </div>
    </div>
  );
}
