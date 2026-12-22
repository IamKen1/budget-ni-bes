"use client";

import Link from "next/link";
import type { CategoryProgress } from "@/lib/queries";
import { formatMoney } from "@/lib/format";
import { ProgressBar } from "@/components/ProgressBar";
import { useBalanceVisibility } from "@/components/BalanceVisibilityContext";
import { ArchiveToggleButton } from "@/components/ArchiveToggleButton";
import { EditCategoryTargets } from "@/components/EditCategoryTargets";
import { AddCategoryForm } from "@/components/AddCategoryForm";
import { toggleArchiveCategory } from "@/lib/actions/categories";
import { useDesktopFilter } from "@/components/desktop/DesktopFilterContext";
import { personLabel } from "@/lib/labels";
import type { Person } from "@/generated/prisma/client";

/** Desktop right column: budget, savings goals, and spending by person. The
 * wallet (accounts, Extra Money, payments) lives in DesktopWalletColumn. */
export function DesktopSidebar({
  view,
  personSpend,
  totalPersonSpend,
  expenseCategories,
  savingsCategories,
}: {
  view: "cutoff" | "month";
  personSpend: Record<Person, number>;
  totalPersonSpend: number;
  expenseCategories: CategoryProgress[];
  savingsCategories: CategoryProgress[];
}) {
  const { filter, setFilter } = useDesktopFilter();
  const { visible } = useBalanceVisibility();
  const money = (n: number) => (visible ? formatMoney(n) : "₱ • • •");
  const budgetedCategories = expenseCategories.filter((c) => c.periodTarget > 0);
  const heading = "text-sm font-semibold text-zinc-500 dark:text-zinc-400";
  const linkCls = "text-xs font-semibold text-emerald-700 dark:text-emerald-400";

  return (
    <aside className="flex w-80 flex-shrink-0 flex-col gap-5 overflow-y-auto border-l border-zinc-200 bg-white px-5 py-5 dark:border-zinc-800 dark:bg-zinc-950">
      <section>
        <div className="flex items-center justify-between px-1 pb-2">
          <h2 className={heading}>Budget {view === "month" ? "this month" : "this cutoff"}</h2>
          <Link href="/categories" className={linkCls}>
            Categories ›
          </Link>
        </div>
        <div className="flex flex-col gap-1 rounded-2xl border border-zinc-200 p-1.5 dark:border-zinc-800">
          {budgetedCategories.map((c) => {
            const active = filter?.type === "category" && filter.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilter(active ? null : { type: "category", id: c.id, label: c.name })}
                aria-pressed={active}
                className={`rounded-xl px-2 py-1.5 text-left transition ${
                  active ? "bg-emerald-50 dark:bg-emerald-950/40" : "hover:bg-zinc-50 dark:hover:bg-zinc-900"
                }`}
              >
                <ProgressBar label={c.name} value={c.periodTotal} target={c.periodTarget} />
              </button>
            );
          })}
          {budgetedCategories.length === 0 && <p className="p-2 text-xs text-zinc-400">No expense categories yet.</p>}
        </div>
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer select-none px-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Manage categories
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {[...expenseCategories, ...savingsCategories].map((c) => (
              <div key={c.id} className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-900">
                <p className="truncate text-[0.6875rem] font-medium">{c.name}</p>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <EditCategoryTargets
                    categoryId={c.id}
                    monthlyTarget={c.monthlyTarget}
                    goalTarget={c.goalTarget}
                    firstHalfTarget={savingsCategories.some((s) => s.id === c.id) ? undefined : c.firstHalfTarget}
                    isCommittedSpend={c.isCommittedSpend}
                    showGoal={savingsCategories.some((s) => s.id === c.id)}
                  />
                  <ArchiveToggleButton id={c.id} archived={c.archived} toggleAction={toggleArchiveCategory} />
                </div>
              </div>
            ))}
            <AddCategoryForm />
          </div>
        </details>
      </section>

      {savingsCategories.length > 0 && (
        <section>
          <div className="flex items-center justify-between px-1 pb-2">
            <h2 className={heading}>Savings goals</h2>
            <span className="text-xs text-zinc-400">{savingsCategories.length} funds</span>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
            {savingsCategories.map((c) => (
              <Link key={c.id} href={`/transactions?categoryId=${c.id}`} className="block">
                <ProgressBar label={c.name} value={c.allTimeTotal} target={c.goalTarget} tone="emerald" showVariance={false} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {totalPersonSpend > 0 && (
        <section>
          <h2 className={`${heading} px-1 pb-2`}>Spending by person</h2>
          <div className="flex gap-3 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
            {(["JENNA", "KENNETH", "SHARED"] as const).map((p) => (
              <div key={p} className="flex-1">
                <p className="text-[0.6875rem] font-medium text-zinc-400">{personLabel[p]}</p>
                <p className="mt-0.5 text-sm font-semibold">{money(personSpend[p])}</p>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100"
                    style={{ width: `${Math.round((personSpend[p] / totalPersonSpend) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}
