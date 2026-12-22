import Link from "next/link";
import { notFound } from "next/navigation";
import dayjs from "dayjs";
import {
  getAllAccounts,
  getAllTransactions,
  getCurrentCutoff,
  getMonthlyAccountBalanceHistory,
  type SerializedTransaction,
} from "@/lib/queries";
import { manilaToday, manilaTodayISO } from "@/lib/dates";
import { accountTypeLabel } from "@/lib/labels";
import { accountColor } from "@/lib/account-colors";
import { toggleArchiveAccount } from "@/lib/actions/accounts";
import { MaskableAmount } from "@/components/MaskableAmount";
import { DeletableTransactionRow } from "@/components/DeletableTransactionRow";
import { EditAccountName } from "@/components/EditAccountName";
import { EditAccountTarget } from "@/components/EditAccountTarget";
import { ArchiveToggleButton } from "@/components/ArchiveToggleButton";
import { BalanceHistoryBars } from "@/components/wallet/BalanceHistoryBars";
import { CheckBalance } from "@/components/wallet/CheckBalance";

const ACTIVITY_LIMIT = 40;

function dayHeading(date: Date): string {
  const d = dayjs(date).startOf("day");
  const today = dayjs(manilaToday()).startOf("day");
  if (d.isSame(today)) return "Today";
  if (d.isSame(today.subtract(1, "day"))) return "Yesterday";
  return d.format("ddd, MMM D");
}

/** Money into / out of this one account (a transfer counts on both sides). */
function flowFor(tx: SerializedTransaction, accountId: string): number {
  switch (tx.entryType) {
    case "INCOME":
    case "SAVINGS_DEPOSIT":
      return tx.amount;
    case "EXPENSE":
    case "SAVINGS_WITHDRAW":
      return -tx.amount;
    case "TRANSFER":
      return tx.toAccountId === accountId ? tx.amount : -tx.amount;
  }
}

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [accounts, transactions, cutoff, history] = await Promise.all([
    getAllAccounts(),
    getAllTransactions({ accountId: id }),
    getCurrentCutoff(),
    getMonthlyAccountBalanceHistory(),
  ]);
  const account = accounts.find((a) => a.id === id);
  if (!account) notFound();

  const activeIndex = accounts.filter((a) => !a.archived).findIndex((a) => a.id === id);
  const color = account.archived ? "#52525b" : accountColor(activeIndex);
  // Newest first; the newest row's running balance is the current balance.
  const balance = transactions[0]?.runningBalance ?? account.openingBalance;

  let moneyIn = 0;
  let moneyOut = 0;
  for (const tx of transactions) {
    // Balance adjustments only correct the balance; they aren't money in or out.
    if (tx.isAdjustment || tx.date < cutoff.start || tx.date > cutoff.end) continue;
    const flow = flowFor(tx, id);
    if (flow > 0) moneyIn += flow;
    else moneyOut -= flow;
  }

  const months = history.rows
    .slice(0, 6)
    .reverse()
    .map((r) => ({ label: dayjs(`${r.monthKey}-01`).format("MMM"), value: r.balances[id] ?? 0 }));

  const shown = transactions.slice(0, ACTIVITY_LIMIT);
  const groups: { label: string; items: SerializedTransaction[] }[] = [];
  for (const tx of shown) {
    const label = dayHeading(tx.date);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(tx);
    else groups.push({ label, items: [tx] });
  }

  return (
    <div className="-mx-4 -mt-[max(env(safe-area-inset-top),1rem)] flex flex-col gap-4 pb-4 lg:mx-auto lg:mt-0 lg:max-w-lg lg:pt-6">
      <header
        className="px-5 pb-5 pt-[calc(max(env(safe-area-inset-top),1rem)+0.25rem)] text-white lg:rounded-3xl lg:pt-5"
        style={{ backgroundColor: color }}
      >
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm font-semibold text-white/90">
            ‹ Home
          </Link>
          <a
            href="#account-settings"
            aria-label="Account settings"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-lg leading-none"
          >
            ···
          </a>
        </div>
        <p className="mt-4 text-xs font-medium text-white/75">
          {account.name} · {accountTypeLabel[account.type]}
          {account.archived && " · Archived"}
        </p>
        <p className="text-4xl font-bold tracking-tight tabular-nums">
          <MaskableAmount value={balance} />
        </p>
        {months.length > 1 && <BalanceHistoryBars months={months} />}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/12 px-3 py-2" style={{ backgroundColor: "rgba(255,255,255,0.12)" }}>
            <p className="text-[0.6875rem] font-medium text-white/75">In · this cutoff</p>
            <p className="text-base font-semibold tabular-nums">
              +<MaskableAmount value={moneyIn} />
            </p>
          </div>
          <div className="rounded-xl px-3 py-2" style={{ backgroundColor: "rgba(255,255,255,0.12)" }}>
            <p className="text-[0.6875rem] font-medium text-white/75">Out · this cutoff</p>
            <p className="text-base font-semibold tabular-nums">
              −<MaskableAmount value={moneyOut} />
            </p>
          </div>
        </div>
      </header>

      {!account.archived && (
        <CheckBalance
          accountId={id}
          accountName={account.name}
          lastCheckedLabel={
            account.lastCheckedAt ? dayjs(manilaTodayISO(account.lastCheckedAt)).format("MMM D, YYYY") : null
          }
        />
      )}

      {!account.archived && (
        <div className="grid grid-cols-3 gap-2 px-4">
          <ActionLink href={`/transactions/new?type=TRANSFER&accountId=${id}`} label="Transfer" icon="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
          <ActionLink href={`/transactions/new?accountId=${id}`} label="Add" icon="M12 5v14M5 12h14" />
          <ActionLink href={`/transactions?accountId=${id}`} label="Full history" icon="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
        </div>
      )}

      <section className="px-4">
        <div className="flex flex-col rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="px-2 pb-0.5 pt-2 text-[0.625rem] font-bold uppercase tracking-wider text-zinc-400">
                {group.label}
              </p>
              {group.items.map((tx) => (
                <DeletableTransactionRow key={tx.id} transaction={tx} />
              ))}
            </div>
          ))}
          {transactions.length === 0 && <p className="p-3 text-sm text-zinc-400">No transactions in this account yet.</p>}
          {transactions.length > ACTIVITY_LIMIT && (
            <Link
              href={`/transactions?accountId=${id}`}
              className="px-2 py-2.5 text-center text-sm font-semibold text-emerald-700 dark:text-emerald-400"
            >
              See all {transactions.length} transactions ›
            </Link>
          )}
        </div>
      </section>

      <section id="account-settings" className="scroll-mt-4 px-4">
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Account settings</h2>
        <div className="flex flex-col divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white shadow-sm dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {!account.archived && (
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-sm font-medium">Name</span>
              <span className="flex min-w-0 items-center gap-1 text-sm text-zinc-500 dark:text-zinc-400">
                <span className="truncate">{account.name}</span>
                <EditAccountName accountId={id} name={account.name} />
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm font-medium">Monthly target &amp; current balance</span>
            <EditAccountTarget accountId={id} monthlyTarget={account.monthlyTarget} openingBalance={account.openingBalance} />
          </div>
          <Link href="/accounts/history" className="flex items-center justify-between px-4 py-3 text-sm font-medium">
            Balance history <span className="text-zinc-400">›</span>
          </Link>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm font-medium">{account.archived ? "Restore this account" : "Archive this account"}</span>
            <ArchiveToggleButton id={id} archived={account.archived} toggleAction={toggleArchiveAccount} />
          </div>
        </div>
      </section>
    </div>
  );
}

function ActionLink({ href, label, icon }: { href: string; label: string; icon: string }) {
  return (
    <Link
      href={href}
      className="flex flex-col items-center gap-1 rounded-2xl border border-zinc-200 bg-white py-2.5 text-xs font-semibold shadow-sm transition active:scale-[0.98] dark:border-zinc-800 dark:bg-zinc-900"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem]">
        <path d={icon} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </Link>
  );
}
