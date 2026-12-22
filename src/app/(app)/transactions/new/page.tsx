import { getAllAccounts, getAllCategories } from "@/lib/queries";
import { NewTransactionForm } from "@/components/NewTransactionForm";
import type { EntryType } from "@/generated/prisma/client";

const ENTRY_TYPES: EntryType[] = ["EXPENSE", "INCOME", "SAVINGS_DEPOSIT", "SAVINGS_WITHDRAW", "TRANSFER"];

export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; accountId?: string }>;
}) {
  const { type, accountId } = await searchParams;
  const [accounts, categories] = await Promise.all([getAllAccounts(), getAllCategories()]);
  const defaultEntryType = ENTRY_TYPES.find((t) => t === type);

  return (
    <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <NewTransactionForm
        accounts={accounts.filter((a) => !a.archived)}
        categories={categories.filter((c) => !c.archived)}
        defaultEntryType={defaultEntryType}
        defaultAccountId={accountId}
      />
    </div>
  );
}
