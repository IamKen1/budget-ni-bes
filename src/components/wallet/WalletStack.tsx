"use client";

import Link from "next/link";
import type { AccountType } from "@/generated/prisma/client";
import { accountTypeLabel } from "@/lib/labels";
import { accountColor } from "@/lib/account-colors";
import { MaskableAmount } from "@/components/MaskableAmount";
import { BalanceVisibilityToggle } from "@/components/BalanceVisibilityToggle";
import { useBalanceVisibility } from "@/components/BalanceVisibilityContext";
import { useDesktopFilter } from "@/components/desktop/DesktopFilterContext";

export type WalletAccount = { id: string; name: string; type: AccountType; balance: number };

type Props = {
  /** In account order (sortOrder). The first account sits right behind the Extra Money card. */
  accounts: WalletAccount[];
  view: "cutoff" | "month";
  extraMoney: number;
  spendingBalance: number;
  /** Budget still left in categories that aren't over — reserved out of the spending money. */
  categoryRemaining: number;
  totalBalance: number;
  perDay: number;
  periodEndLabel: string;
  /** Names of the accounts counted as spending money, for the card's caption. */
  spendingAccountNames: string[];
  /** Monthly target summed across spending accounts (0 = none set). */
  spendingTarget?: number;
  /** "link": a card opens that account's page (mobile). "filter": a card filters the transaction list (desktop). */
  mode: "link" | "filter";
};

const PEEK = "h-28 -mb-[4.5rem]"; // 112px card, 40px of it visible above the next one

export function WalletStack(props: Props) {
  const { accounts, mode } = props;
  // Back of the stack first, so the first account in the order lands in front.
  const ordered = accounts.map((a, i) => ({ ...a, color: accountColor(i) })).reverse();

  return (
    // Home renders the desktop and mobile layouts side by side (one hidden by
    // CSS), so only the mobile stack carries the id StickyPeriodBar watches.
    <div id={mode === "link" ? "wallet-stack" : undefined} className="flex flex-col">
      {ordered.map((a) =>
        mode === "link" ? (
          <Link
            key={a.id}
            href={`/accounts/${a.id}`}
            className={`${PEEK} block rounded-[20px] px-4 pt-2.5 text-white shadow-[0_-4px_14px_-6px_rgba(0,0,0,0.35)] transition active:brightness-110`}
            style={{ backgroundColor: a.color }}
          >
            <CardHeader account={a} />
          </Link>
        ) : (
          <FilterCard key={a.id} account={a} />
        )
      )}
      <ExtraMoneyCard {...props} />
    </div>
  );
}

function CardHeader({ account, selected }: { account: WalletAccount; selected?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-semibold">{account.name}</span>
        <span
          className={`shrink-0 rounded px-1 py-px text-[9px] font-bold tracking-wider ${
            selected ? "bg-white text-zinc-900" : "border border-white/35 text-white/75"
          }`}
        >
          {selected ? "FILTERING" : accountTypeLabel[account.type].toUpperCase()}
        </span>
      </span>
      <MaskableAmount value={account.balance} className="shrink-0 text-sm font-semibold tabular-nums" />
    </div>
  );
}

function FilterCard({ account }: { account: WalletAccount & { color: string } }) {
  const { filter, setFilter } = useDesktopFilter();
  const active = filter?.type === "account" && filter.id === account.id;
  return (
    <button
      type="button"
      onClick={() => setFilter(active ? null : { type: "account", id: account.id, label: account.name })}
      aria-pressed={active}
      title={active ? "Show all transactions" : `Show only ${account.name}`}
      // Buttons center their content vertically; pin it to the visible top strip.
      className={`${PEEK} flex w-full flex-col justify-start rounded-[20px] px-4 pt-2.5 text-left text-white shadow-[0_-4px_14px_-6px_rgba(0,0,0,0.35)] transition hover:brightness-110 ${
        active ? "translate-x-3 ring-2 ring-white/90 ring-inset" : ""
      }`}
      style={{ backgroundColor: account.color }}
    >
      <CardHeader account={account} selected={active} />
    </button>
  );
}

function ExtraMoneyCard({
  view,
  extraMoney,
  spendingBalance,
  categoryRemaining,
  totalBalance,
  perDay,
  periodEndLabel,
  spendingAccountNames,
  spendingTarget = 0,
}: Props) {
  const { visible } = useBalanceVisibility();
  const reserved = Math.max(0, Math.min(categoryRemaining, spendingBalance));
  const extra = Math.max(0, spendingBalance - reserved);
  const base = reserved + extra;
  const reservedPct = base > 0 ? (reserved / base) * 100 : 0;

  return (
    <div className="relative rounded-[22px] border border-zinc-200 bg-white p-4 shadow-[0_-10px_26px_-10px_rgba(0,0,0,0.32)] dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Extra Money</p>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="flex gap-0.5 rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800">
            {(["cutoff", "month"] as const).map((v) => (
              <Link
                key={v}
                href={`/?view=${v}`}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  view === v
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {v === "cutoff" ? "Cutoff" : "Month"}
              </Link>
            ))}
          </div>
          <BalanceVisibilityToggle className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 transition active:scale-90 dark:bg-zinc-800 dark:text-zinc-400" />
        </div>
      </div>

      <p
        className={`mt-1 text-4xl font-bold tracking-tight tabular-nums ${
          extraMoney < 0 ? "text-red-600 dark:text-red-400" : ""
        }`}
      >
        <MaskableAmount value={extraMoney} />
      </p>

      {extraMoney < 0 ? (
        <p className="mt-1.5 inline-block rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
          Spending money won’t cover the remaining budget
        </p>
      ) : (
        <p className="mt-1.5 inline-block rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          Safe to spend
          {perDay > 0 && (
            <>
              {" "}· ≈ <MaskableAmount value={perDay} /> / day until {periodEndLabel}
            </>
          )}
        </p>
      )}

      {base > 0 && (
        <>
          <div className="mt-3 flex h-2 gap-0.5" aria-hidden>
            {visible && reserved > 0 && (
              <span className="h-full rounded-[3px] bg-zinc-900 dark:bg-zinc-200" style={{ width: `${reservedPct}%` }} />
            )}
            {visible && extra > 0 && (
              <span className="h-full flex-1 rounded-[3px] bg-emerald-600" />
            )}
            {!visible && <span className="h-full flex-1 rounded-[3px] bg-zinc-200 dark:bg-zinc-700" />}
          </div>
          <div className="mt-1.5 flex justify-between gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-sm bg-zinc-900 dark:bg-zinc-200" />
              Reserved for budgets <MaskableAmount value={reserved} />
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-sm bg-emerald-600" />
              Extra <MaskableAmount value={extra} />
            </span>
          </div>
        </>
      )}

      <p className="mt-1.5 text-[11px] text-zinc-400">
        Spending money ({spendingAccountNames.join(" + ")}): <MaskableAmount value={spendingBalance} />
        {spendingTarget > 0 && (
          <>
            {" "}of <MaskableAmount value={spendingTarget} /> target
          </>
        )}
      </p>

      <div className="mt-2.5 flex items-center justify-between border-t border-zinc-100 pt-2.5 text-xs dark:border-zinc-800">
        <span className="text-zinc-500 dark:text-zinc-400">
          Total balance{" "}
          <MaskableAmount value={totalBalance} className="font-semibold text-zinc-900 dark:text-zinc-100" />
        </span>
        <Link href={`/extra-money?view=${view}`} className="font-semibold text-emerald-700 dark:text-emerald-400">
          Breakdown ›
        </Link>
      </div>
    </div>
  );
}
