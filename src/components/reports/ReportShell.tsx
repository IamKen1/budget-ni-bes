import Link from "next/link";
import type { ReactNode } from "react";
import { REPORT_RANGES, type ReportRange } from "@/lib/reports";

/** Frame for one report page: back to the Reports home, title, and (when the
 * report depends on it) the 3 / 6 / 12-month period picker. */
export function ReportShell({
  title,
  subtitle,
  range,
  rangePath,
  backHref,
  backLabel = "Reports",
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  range?: ReportRange;
  /** Path the period links point at; omit to hide the picker. */
  rangePath?: string;
  backHref?: string;
  backLabel?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 pb-4 lg:mx-auto lg:max-w-4xl lg:px-8 lg:pt-6">
      <header className="flex flex-col gap-3 pt-2">
        <Link
          href={backHref ?? (range ? `/reports?range=${range}` : "/reports")}
          className="self-start text-sm font-semibold text-emerald-700 dark:text-emerald-400"
        >
          ‹ {backLabel}
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">{title}</h1>
            {subtitle && <p className="text-sm text-zinc-500 dark:text-zinc-400">{subtitle}</p>}
          </div>
          {range && rangePath && <RangePicker range={range} path={rangePath} />}
        </div>
      </header>
      {children}
    </div>
  );
}

export function RangePicker({ range, path }: { range: ReportRange; path: string }) {
  return (
    <nav className="flex gap-0.5 self-start rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-900" aria-label="Period">
      {REPORT_RANGES.map((r) => (
        <Link
          key={r}
          href={`${path}?range=${r}`}
          scroll={false}
          aria-current={range === r ? "page" : undefined}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
            range === r
              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
              : "text-zinc-500 dark:text-zinc-400"
          }`}
        >
          {r === 12 ? "1 year" : `${r} months`}
        </Link>
      ))}
    </nav>
  );
}
