"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useChat } from "@/components/ChatContext";
import { useBalanceVisibility } from "@/components/BalanceVisibilityContext";
import type { BriefFact, BriefTone } from "@/lib/brief";

const DOT: Record<BriefTone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  info: "bg-zinc-300 dark:bg-zinc-600",
};

/** Peso amounts in a sentence, hidden when balances are hidden. */
export function MaskedText({ text }: { text: string }) {
  const { visible } = useBalanceVisibility();
  return <>{visible ? text : text.replace(/[−-]?₱\s?[\d,]+(?:\.\d+)?/g, "₱•••")}</>;
}

const SHOWN = 3;

export function DailyBriefCard({ dateLabel, facts, tip }: { dateLabel: string; facts: BriefFact[]; tip: ReactNode }) {
  const { ask } = useChat();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? facts : facts.slice(0, SHOWN);

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
          <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden>
            <path
              d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
          </svg>
          Today&apos;s brief · {dateLabel}
        </p>
        <button
          type="button"
          onClick={() => ask("Give me today's brief.")}
          className="shrink-0 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
        >
          Ask Bes AI ›
        </button>
      </div>

      {tip}

      <ul className="flex flex-col gap-2 px-4 pb-3 pt-2">
        {shown.map((f, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[0.8125rem] leading-snug text-zinc-700 dark:text-zinc-300">
            <span className={`mt-[0.4rem] h-1.5 w-1.5 shrink-0 rounded-full ${DOT[f.tone]}`} aria-hidden />
            <span className="min-w-0 flex-1">
              {f.href ? (
                <Link href={f.href} className="underline-offset-2 hover:underline">
                  <MaskedText text={f.text} />
                </Link>
              ) : (
                <MaskedText text={f.text} />
              )}
              {f.ask && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => ask(f.ask!.prompt)}
                    className="font-semibold text-emerald-600 dark:text-emerald-400"
                  >
                    {f.ask.label} ›
                  </button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {facts.length > SHOWN && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="w-full border-t border-zinc-100 py-2 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
        >
          {expanded ? "Show less" : `Show ${facts.length - SHOWN} more`}
        </button>
      )}
    </section>
  );
}

export function BriefTipText({ tip }: { tip: string }) {
  return (
    <p className="px-4 pt-2 text-sm font-medium leading-snug text-zinc-900 dark:text-zinc-100">
      <MaskedText text={tip} />
    </p>
  );
}

export function BriefTipSkeleton() {
  return (
    <div className="flex flex-col gap-1.5 px-4 pt-2.5" aria-hidden>
      <span className="h-3 w-11/12 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
      <span className="h-3 w-2/3 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
    </div>
  );
}

export function DailyBriefSkeleton() {
  return (
    <div className="h-36 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" aria-hidden />
  );
}
