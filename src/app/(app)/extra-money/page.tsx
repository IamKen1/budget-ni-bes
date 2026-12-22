import Link from "next/link";
import {
  getAccountsWithBalances,
  getExpenseCategoriesWithProgress,
  computeExtraMoney,
  SPENDING_ACCOUNT_NAMES,
  monthRange,
  getCurrentCutoff,
} from "@/lib/queries";
import { periodProgress } from "@/lib/category-status";
import { accountColor } from "@/lib/account-colors";
import { ProgressBar } from "@/components/ProgressBar";
import { MaskableAmount } from "@/components/MaskableAmount";

export default async function ExtraMoneyPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view: viewParam } = await searchParams;
  const view = viewParam === "month" ? "month" : "cutoff";
  const currentCutoff = await getCurrentCutoff();
  const period = view === "month" ? monthRange() : currentCutoff;
  const targetScope = view === "month" ? "month" : currentCutoff.scope;

  const [accounts, categories] = await Promise.all([
    getAccountsWithBalances(),
    getExpenseCategoriesWithProgress(period, targetScope),
  ]);

  const { spendingBalance, categoryRemaining, overBudgetCategories, extraMoney } = computeExtraMoney(
    accounts,
    categories
  );
  const colorById = new Map(accounts.map((a, i) => [a.id, accountColor(i)]));
  const spendingAccounts = accounts.filter((a) => SPENDING_ACCOUNT_NAMES.includes(a.name));
  const notOverCategories = categories
    .filter((c) => c.periodTarget > 0 && c.periodTotal <= c.periodTarget)
    .sort((a, b) => b.periodTarget - b.periodTotal - (a.periodTarget - a.periodTotal));
  const { daysLeft } = periodProgress(period);
  const perDay = daysLeft > 0 && extraMoney > 0 ? extraMoney / daysLeft : 0;

  return (
    <div className="flex flex-col gap-3 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <header className="pt-2">
        <Link href={`/?view=${view}`} className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          ‹ Home
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Extra Money</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {period.label.replace("-", "–")} · how it’s computed
        </p>
      </header>

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-baseline justify-between px-4 pb-1 pt-3 text-[0.6875rem] font-bold tracking-wider text-zinc-500 dark:text-zinc-400">
          AVAILABLE BALANCE
          <MaskableAmount value={spendingBalance} className="text-sm tracking-normal text-zinc-900 dark:text-zinc-100" />
        </div>
        <div className="flex flex-col pb-2">
          {spendingAccounts.map((a) => (
            <Link
              key={a.id}
              href={`/accounts/${a.id}`}
              className="flex items-center justify-between px-4 py-2 transition active:bg-zinc-50 dark:active:bg-zinc-800"
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                <i className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colorById.get(a.id) }} />
                {a.name}
              </span>
              <MaskableAmount value={a.balance} className="text-sm font-semibold tabular-nums" />
            </Link>
          ))}
        </div>
      </section>

      <p className="text-center text-lg font-bold text-zinc-400" aria-hidden>
        −
      </p>

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-baseline justify-between px-4 pb-1 pt-3 text-[0.6875rem] font-bold tracking-wider text-zinc-500 dark:text-zinc-400">
          BUDGET STILL LEFT (NOT OVER YET)
          <MaskableAmount value={categoryRemaining} className="text-sm tracking-normal text-zinc-900 dark:text-zinc-100" />
        </div>
        <p className="px-4 pb-2 text-xs text-zinc-400">
          Reserved for these categories. If an amount looks wrong, tap the category to check its transactions.
        </p>
        <div className="flex flex-col gap-3 px-4 pb-4">
          {notOverCategories.map((c) => (
            <Link key={c.id} href={`/transactions?categoryId=${c.id}`} className="block">
              <ProgressBar label={c.name} value={c.periodTotal} target={c.periodTarget} />
            </Link>
          ))}
          {notOverCategories.length === 0 && <p className="text-sm text-zinc-400">No budget left this period.</p>}
        </div>
      </section>

      <p className="text-center text-lg font-bold text-zinc-400" aria-hidden>
        =
      </p>

      <section
        className={`flex items-center justify-between rounded-2xl px-4 py-3.5 text-white ${
          extraMoney < 0 ? "bg-red-700" : "bg-zinc-900 dark:bg-zinc-800"
        }`}
      >
        <div>
          <p className="text-sm font-semibold">Extra Money</p>
          <p className="text-xs text-white/70">
            {extraMoney < 0 ? (
              "Spending money won’t cover the remaining budget"
            ) : perDay > 0 ? (
              <>
                ≈ <MaskableAmount value={perDay} /> / day for {daysLeft} {daysLeft === 1 ? "day" : "days"}
              </>
            ) : (
              "Safe to spend"
            )}
          </p>
        </div>
        <MaskableAmount value={extraMoney} className="text-2xl font-bold tracking-tight tabular-nums" />
      </section>

      {overBudgetCategories.length > 0 && (
        <section className="mt-2 rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="px-4 pb-1 pt-3 text-[0.6875rem] font-bold tracking-wider text-red-600 dark:text-red-400">
            ALREADY OVER · NOT SUBTRACTED
          </div>
          <p className="px-4 pb-2 text-xs text-zinc-400">
            The overspending already came out of the account balance above, so it isn’t subtracted again.
          </p>
          <div className="flex flex-col gap-3 px-4 pb-4">
            {overBudgetCategories.map((c) => (
              <Link key={c.id} href={`/transactions?categoryId=${c.id}`} className="block">
                <ProgressBar label={c.name} value={c.periodTotal} target={c.periodTarget} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
