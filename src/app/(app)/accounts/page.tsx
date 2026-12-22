import Link from "next/link";
import dayjs from "dayjs";
import { manilaTodayISO } from "@/lib/dates";
import { getAllAccounts, getNetWorth } from "@/lib/queries";
import { accountTypeLabel } from "@/lib/labels";
import { accountColor } from "@/lib/account-colors";
import { AddAccountForm } from "@/components/AddAccountForm";
import { ArchiveToggleButton } from "@/components/ArchiveToggleButton";
import { EditAccountTarget } from "@/components/EditAccountTarget";
import { ReorderAccountButtons } from "@/components/ReorderAccountButtons";
import { toggleArchiveAccount } from "@/lib/actions/accounts";
import { MaskableAmount } from "@/components/MaskableAmount";

export default async function AccountsPage() {
  const [accounts, netWorth] = await Promise.all([getAllAccounts(), getNetWorth()]);
  const withBalances = netWorth.accounts;
  const balanceById = new Map(withBalances.map((a) => [a.id, a.balance]));
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const total = withBalances.reduce((s, a) => s + a.balance, 0);

  return (
    <div className="flex flex-col gap-4 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <header className="flex items-end justify-between pt-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Accounts</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Total <MaskableAmount value={total} className="font-semibold text-zinc-900 dark:text-zinc-100" /> · the
            order here is the wallet order on Home
          </p>
        </div>
        <Link href="/accounts/history" className="shrink-0 text-sm font-medium text-emerald-600 dark:text-emerald-400">
          Balance history ›
        </Link>
      </header>

      <Link
        href="/net-worth"
        className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm transition active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Net worth</span>
          <span className="block text-xs text-zinc-500 dark:text-zinc-400">
            Accounts minus <MaskableAmount value={netWorth.debts} /> owed on loans
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <MaskableAmount value={netWorth.netWorth} className="text-base font-bold tabular-nums" />
          <span className="text-zinc-400" aria-hidden>
            ›
          </span>
        </span>
      </Link>

      <div className="flex flex-col gap-2.5">
        {active.map((account, index) => {
          const balance = balanceById.get(account.id) ?? 0;
          const targetPct =
            account.monthlyTarget > 0 ? Math.max(0, Math.min(100, Math.round((balance / account.monthlyTarget) * 100))) : 0;
          return (
            <div
              key={account.id}
              className="rounded-[20px] p-3 pr-3.5 text-white shadow-sm"
              style={{ backgroundColor: accountColor(index) }}
            >
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-white/10 text-white [&_button]:text-white/80">
                  <ReorderAccountButtons accountId={account.id} isFirst={index === 0} isLast={index === active.length - 1} />
                </div>
                <Link href={`/accounts/${account.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[0.9375rem] font-semibold">{account.name}</span>
                    <span className="block text-[0.6875rem] font-medium text-white/70">
                      {accountTypeLabel[account.type]}
                      {account.monthlyTarget > 0 && (
                        <>
                          {" "}· target <MaskableAmount value={account.monthlyTarget} /> / month
                        </>
                      )}
                      {" · "}
                      {account.lastCheckedAt
                        ? `Checked ${dayjs(manilaTodayISO(account.lastCheckedAt)).format("MMM D")}`
                        : "Not checked yet"}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <MaskableAmount value={balance} className="text-base font-bold tabular-nums" />
                    <span className="text-white/60">›</span>
                  </span>
                </Link>
              </div>
              {account.monthlyTarget > 0 && (
                <div className="ml-11 mt-2 h-1.5 overflow-hidden rounded-full bg-white/25">
                  <div className="h-full rounded-full bg-white" style={{ width: `${targetPct}%` }} />
                </div>
              )}
              <div className="ml-11 mt-2.5 flex items-center justify-between gap-2 [&_button]:bg-white/15 [&_button]:text-white [&_input]:bg-white [&_input]:text-zinc-900 [&_p]:text-white">
                <EditAccountTarget
                  accountId={account.id}
                  monthlyTarget={account.monthlyTarget}
                  openingBalance={account.openingBalance}
                />
                <ArchiveToggleButton id={account.id} archived={false} toggleAction={toggleArchiveAccount} />
              </div>
            </div>
          );
        })}
        {active.length === 0 && <p className="p-3 text-sm text-zinc-400">No accounts yet.</p>}
      </div>

      {archived.length > 0 && (
        <details className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium text-zinc-500 dark:text-zinc-400">
            Archived accounts ({archived.length})<span>Show ›</span>
          </summary>
          <div className="flex flex-col divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
            {archived.map((account) => (
              <div key={account.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <Link href={`/accounts/${account.id}`} className="min-w-0">
                  <span className="block truncate text-sm font-medium">{account.name}</span>
                  <span className="block text-xs text-zinc-400">{accountTypeLabel[account.type]}</span>
                </Link>
                <ArchiveToggleButton id={account.id} archived toggleAction={toggleArchiveAccount} />
              </div>
            ))}
          </div>
        </details>
      )}

      <AddAccountForm />
    </div>
  );
}
