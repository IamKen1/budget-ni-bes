import type { CSSProperties, ReactNode } from "react";
import { MaskableAmount } from "@/components/MaskableAmount";

/**
 * Shared pieces for the Reports module. Server components (MaskableAmount is the
 * only client bit, so every amount respects the hide-balances toggle).
 *
 * Series colors come from the validated categorical palette (slots 1–3, which
 * clear the colorblind checks as a set), with stepped dark-mode values. Status
 * colors (red/amber) are reserved for over / near budget and always ship with
 * a text label.
 */
export const SERIES = {
  blue: { bg: "bg-[#257de0] dark:bg-[#338ced]", dot: "bg-[#257de0] dark:bg-[#338ced]" },
  orange: { bg: "bg-[#f47230] dark:bg-[#e76624]", dot: "bg-[#f47230] dark:bg-[#e76624]" },
  aqua: { bg: "bg-[#00b894] dark:bg-[#00a888]", dot: "bg-[#00b894] dark:bg-[#00a888]" },
} as const;

export function Card({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 lg:p-5 ${className}`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "default" | "good" | "bad" | "warn";
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "bad"
      ? "text-red-600 dark:text-red-400"
      : tone === "warn"
      ? "text-amber-600 dark:text-amber-400"
      : "";
  return (
    <div className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className={`mt-1 truncate text-lg font-semibold tabular-nums lg:text-xl ${toneClass}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[0.6875rem] text-zinc-400">{sub}</p>}
    </div>
  );
}

export function Money({ value, className }: { value: number; className?: string }) {
  return <MaskableAmount value={Math.round(value)} className={className} />;
}

/**
 * Hover/tap tooltip without client JS: the trigger is focusable, so a tap on
 * mobile focuses it and shows the tip; hover does the same on desktop.
 */
export function Tip({
  children,
  tip,
  className = "",
  style,
}: {
  children: ReactNode;
  tip: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span tabIndex={0} className={`group/tip relative outline-none ${className}`} style={style}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden w-max max-w-[14rem] -translate-x-1/2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[0.6875rem] font-medium leading-snug text-white shadow-lg group-hover/tip:block group-focus/tip:block dark:bg-zinc-100 dark:text-zinc-900"
      >
        {tip}
      </span>
    </span>
  );
}

export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.6875rem] text-zinc-500 dark:text-zinc-400">
      <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
      {label}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-zinc-400">{children}</p>;
}

export function ChangeBadge({ change, invert = true }: { change: number | null; invert?: boolean }) {
  if (change === null) return <span className="text-xs text-zinc-400">No data before</span>;
  // For spending, up is bad (invert = true).
  const up = change > 0;
  const bad = invert ? up : !up;
  const flat = Math.abs(change) < 0.005;
  const cls = flat
    ? "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
    : bad
    ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400"
    : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400";
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${cls}`}>
      {flat ? "No change" : `${up ? "▲" : "▼"} ${Math.round(Math.abs(change) * 100)}%`}
    </span>
  );
}

export const percent = (n: number) => `${Math.round(n * 100)}%`;
