import type {
  SerializedAccount,
  SerializedTransaction,
  CategoryProgress,
  LoanPaymentMonthGroup,
  EarlySalarySuggestion,
} from "@/lib/queries";
import type { Person } from "@/generated/prisma/client";
import { DesktopSidebar } from "@/components/desktop/DesktopSidebar";
import { DesktopWalletColumn } from "@/components/desktop/DesktopWalletColumn";
import { AddTransactionButton } from "@/components/desktop/AddTransactionButton";
import { DesktopTransactionPanel } from "@/components/desktop/DesktopTransactionPanel";
import { DesktopFilterProvider } from "@/components/desktop/DesktopFilterContext";

/** Desktop Home: wallet on the left, transactions in the middle, budget on the right. */
export function DesktopDashboard({
  view,
  periodLabel,
  daysLeft,
  cutoffAdvanced,
  totalBalance,
  extraMoney,
  spendingBalance,
  totalCategoryRemaining,
  perDay,
  periodEndLabel,
  spendingAccountNames,
  spendingTarget,
  personSpend,
  totalPersonSpend,
  accounts,
  expenseCategories,
  savingsCategories,
  overCategories,
  transactions,
  upcomingLoanGroup,
  salarySuggestion,
}: {
  view: "cutoff" | "month";
  periodLabel: string;
  daysLeft: number;
  cutoffAdvanced: boolean;
  totalBalance: number;
  extraMoney: number;
  spendingBalance: number;
  totalCategoryRemaining: number;
  perDay: number;
  periodEndLabel: string;
  spendingAccountNames: string[];
  spendingTarget: number;
  personSpend: Record<Person, number>;
  totalPersonSpend: number;
  accounts: (SerializedAccount & { balance: number })[];
  expenseCategories: CategoryProgress[];
  savingsCategories: CategoryProgress[];
  overCategories: CategoryProgress[];
  transactions: SerializedTransaction[];
  upcomingLoanGroup: LoanPaymentMonthGroup | null;
  salarySuggestion: EarlySalarySuggestion | null;
}) {
  return (
    <DesktopFilterProvider>
      <div className="flex h-dvh w-full overflow-hidden">
        <DesktopWalletColumn
          view={view}
          periodLabel={periodLabel}
          daysLeft={daysLeft}
          cutoffAdvanced={cutoffAdvanced}
          accounts={accounts}
          extraMoney={extraMoney}
          spendingBalance={spendingBalance}
          totalCategoryRemaining={totalCategoryRemaining}
          totalBalance={totalBalance}
          perDay={perDay}
          periodEndLabel={periodEndLabel}
          spendingAccountNames={spendingAccountNames}
          spendingTarget={spendingTarget}
          upcomingLoanGroup={upcomingLoanGroup}
          overCategories={overCategories}
          salarySuggestion={salarySuggestion}
        />
        <main className="flex min-w-0 flex-1 flex-col bg-zinc-50 dark:bg-zinc-900/40">
          <AddTransactionButton accounts={accounts} categories={[...expenseCategories, ...savingsCategories]} />
          <DesktopTransactionPanel transactions={transactions} />
        </main>
        <DesktopSidebar
          view={view}
          personSpend={personSpend}
          totalPersonSpend={totalPersonSpend}
          expenseCategories={expenseCategories}
          savingsCategories={savingsCategories}
        />
      </div>
    </DesktopFilterProvider>
  );
}
