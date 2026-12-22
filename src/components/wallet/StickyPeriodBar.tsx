"use client";

import { useEffect, useState } from "react";
import { MaskableAmount } from "@/components/MaskableAmount";

/** Mobile: once the wallet scrolls out of view, keep the cutoff and Extra Money pinned at the top. */
export function StickyPeriodBar({
  label,
  daysLeftText,
  extraMoney,
}: {
  label: string;
  daysLeftText: string;
  extraMoney: number;
}) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const target = document.getElementById("wallet-stack");
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => setShow(!entry.isIntersecting && entry.boundingClientRect.bottom < 0),
      { threshold: 0 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      aria-hidden={!show}
      className={`fixed inset-x-0 top-0 z-30 border-b border-zinc-200/80 bg-white/90 backdrop-blur-lg transition-transform duration-200 lg:hidden dark:border-zinc-800/80 dark:bg-zinc-950/90 ${
        show ? "translate-y-0" : "-translate-y-full"
      }`}
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-2.5">
        <p className="truncate text-sm font-semibold">
          {label} <span className="font-normal text-zinc-500 dark:text-zinc-400">· {daysLeftText}</span>
        </p>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
            extraMoney < 0
              ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
              : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
          }`}
        >
          Extra <MaskableAmount value={extraMoney} />
        </span>
      </div>
    </div>
  );
}
