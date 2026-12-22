"use client";

import Link from "next/link";
import dayjs from "dayjs";
import { manilaToday } from "@/lib/dates";
import type { SerializedAccount, CategoryProgress, LoanPaymentMonthGroup, EarlySalarySuggestion } from "@/lib/queries";
import { logout } from "@/lib/actions/session";
import { WalletStack } from "@/components/wallet/WalletStack";
import { EarlySalaryPrompt } from "@/components/wallet/EarlySalaryPrompt";
import { MaskableAmount } from "@/components/MaskableAmount";
import { MarkPaidButton } from "@/components/MarkPaidButton";
import { RefreshButton } from "@/components/RefreshButton";
import { SpecialDayBanner } from "@/components/SpecialDayBanner";

const iconBtn =
  "flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 transition hover:text-zinc-900 active:scale-95 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100";

export function DesktopWalletColumn({
  view,
  periodLabel,
  daysLeft,
  cutoffAdvanced,
  accounts,
  extraMoney,
  spendingBalance,
  totalCategoryRemaining,
  totalBalance,
  perDay,
  periodEndLabel,
  spendingAccountNames,
  spendingTarget,
  upcomingLoanGroup,
  overCategories,
  salarySuggestion,
}: {
  view: "cutoff" | "month";
  periodLabel: string;
  daysLeft: number;
  cutoffAdvanced: boolean;
  accounts: (SerializedAccount & { balance: number })[];
  extraMoney: number;
  spendingBalance: number;
  totalCategoryRemaining: number;
  totalBalance: number;
  perDay: number;
  periodEndLabel: string;
  spendingAccountNames: string[];
  spendingTarget: number;
  upcomingLoanGroup: LoanPaymentMonthGroup | null;
  overCategories: CategoryProgress[];
  salarySuggestion: EarlySalarySuggestion | null;
}) {
  const unpaid = upcomingLoanGroup?.payments.filter((p) => !p.paid) ?? [];
  const today = dayjs(manilaToday()).startOf("day");

  return (
    <aside className="flex w-88 shrink-0 flex-col gap-4 overflow-y-auto border-r border-zinc-200 bg-white px-5 py-5 dark:border-zinc-800 dark:bg-zinc-950">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Hi, Bes</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <RefreshButton />
            <Link href="/reports" aria-label="Reports" title="Reports" className={iconBtn}>
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path d="M4 19V5m0 14h16M8 19v-6m4 6V9m4 10v-4" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <Link href="/settings" aria-label="Settings" title="Settings" className={iconBtn}>
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth={1.8} />
                <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
              </svg>
            </Link>
            <form action={logout}>
              <button type="submit" aria-label="Log out" title="Log out" className={iconBtn}>
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </form>
          </div>
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{periodLabel.replace("-", "–")}</h1>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {daysLeft} {daysLeft === 1 ? "day" : "days"} left
            </span>
            {view === "cutoff" && (
              <>
                {" · "}
                <Link
                  href="/settings#cutoff"
                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  {cutoffAdvanced ? "Started early" : "Salary came early?"}
                </Link>
              </>
            )}
          </p>
        </div>
      </header>

      <SpecialDayBanner />

      {salarySuggestion && view === "cutoff" && <EarlySalaryPrompt suggestion={salarySuggestion} />}

      <WalletStack
        mode="filter"
        accounts={accounts}
        view={view}
        extraMoney={extraMoney}
        spendingBalance={spendingBalance}
        categoryRemaining={totalCategoryRemaining}
        totalBalance={totalBalance}
        perDay={perDay}
        periodEndLabel={periodEndLabel}
        spendingAccountNames={spendingAccountNames}
        spendingTarget={spendingTarget}
      />
      <p className="-mt-2 text-center text-[0.6875rem] text-zinc-400">Click a card to show only that account’s transactions</p>

      {(unpaid.length > 0 || overCategories.length > 0) && (
        <section>
          <div className="flex items-center justify-between px-1 pb-2">
            <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">Needs attention</h2>
            <Link href="/loans" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              All loans ›
            </Link>
          </div>
          <ul className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {unpaid.slice(0, 4).map((p) => {
              const due = dayjs(p.dueDate).startOf("day");
              const days = due.diff(today, "day");
              const tone =
                days < 0 ? "text-red-600 dark:text-red-400" : days <= 3 ? "text-amber-700 dark:text-amber-400" : "text-zinc-400";
              const when =
                days < 0
                  ? `Overdue · ${due.format("MMM D")}`
                  : days === 0
                  ? "Due today"
                  : `Due ${due.format("MMM D")} · in ${days} ${days === 1 ? "day" : "days"}`;
              return (
                <li key={p.id} className="flex items-center gap-3 border-b border-zinc-100 px-3.5 py-2.5 last:border-b-0 dark:border-zinc-800">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.payee}</p>
                    <p className={`text-[0.6875rem] font-medium ${tone}`}>{when}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <MaskableAmount value={p.amount} className="text-sm font-semibold" />
                    <MarkPaidButton id={p.id} />
                  </div>
                </li>
              );
            })}
            {overCategories.length > 0 && (
              <li className="flex items-center gap-3 px-3.5 py-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-100 text-sm font-bold text-red-600 dark:bg-red-950 dark:text-red-400" aria-hidden>
                  !
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {overCategories.length} {overCategories.length === 1 ? "category" : "categories"} over budget
                  </p>
                  <p className="truncate text-[0.6875rem] font-medium text-red-600 dark:text-red-400">
                    {overCategories.map((c) => c.name).join(", ")}
                  </p>
                </div>
              </li>
            )}
          </ul>
        </section>
      )}

      <div className="flex justify-between px-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
        <Link href="/accounts">Manage accounts ›</Link>
        <Link href="/net-worth">Net worth ›</Link>
        <Link href="/accounts/history">Balance history ›</Link>
      </div>
    </aside>
  );
}
