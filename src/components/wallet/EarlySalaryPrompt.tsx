"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { advanceCutoff } from "@/lib/actions/cutoff";
import { MaskableAmount } from "@/components/MaskableAmount";
import type { EarlySalarySuggestion } from "@/lib/queries";

const dismissKey = (s: EarlySalarySuggestion) => `early-salary-dismissed:${s.startsOn}`;
const DISMISS_EVENT = "early-salary-dismissed";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(DISMISS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(DISMISS_EVENT, onChange);
  };
}

/** Shown on Home when salary was logged a few days before the next cutoff's normal start. */
export function EarlySalaryPrompt({ suggestion }: { suggestion: EarlySalarySuggestion }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const next = suggestion.nextLabel.replace("-", "–");

  // "Not yet" is remembered per salary date in localStorage. Hidden during the
  // server render (no localStorage there), then shown after hydration if not dismissed.
  const hidden = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(dismissKey(suggestion)) === "1",
    () => true
  );

  if (hidden) return null;

  return (
    <div className="rounded-[20px] bg-zinc-900 p-4 text-white dark:bg-zinc-800">
      <p className="text-[0.65625rem] font-bold tracking-widest text-emerald-300">SALARY CAME IN EARLY?</p>
      <p className="mt-1.5 text-base font-bold leading-snug">
        <MaskableAmount value={suggestion.amount} /> salary landed in {suggestion.accountNames.join(" & ")}{" "}
        {suggestion.dateLabel}.
      </p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-zinc-300">
        That’s {suggestion.daysEarly} {suggestion.daysEarly === 1 ? "day" : "days"} before the usual start. Start{" "}
        <b className="text-white">{next}</b> {suggestion.dateLabel} so this salary and everything spent from then on
        counts toward the new cutoff?
      </p>
      {error && <p className="mt-2 text-xs font-medium text-red-300">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await advanceCutoff(suggestion.startsOn).catch(() => ({
                error: "Couldn't save — check your connection and try again.",
              }));
              if (result.error) setError(result.error);
              else router.refresh();
            })
          }
          className="flex-1 rounded-xl bg-white py-2.5 text-sm font-bold text-zinc-900 transition active:scale-[0.98] disabled:opacity-60"
        >
          {isPending ? "Starting…" : `Start ${next}`}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={() => {
            localStorage.setItem(dismissKey(suggestion), "1");
            window.dispatchEvent(new Event(DISMISS_EVENT));
          }}
          className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold transition active:scale-[0.98]"
        >
          Not yet
        </button>
      </div>
      <p className="mt-2.5 text-center text-[0.6875rem] text-zinc-400">
        Different date, or need to undo?{" "}
        <Link href="/settings#cutoff" className="font-semibold text-zinc-200 underline underline-offset-2">
          Settings › Cutoff
        </Link>
      </p>
    </div>
  );
}
