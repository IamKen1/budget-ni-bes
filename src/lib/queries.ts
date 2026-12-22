import dayjs from "dayjs";
import { manilaToday } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import type { Account, Category, LoanPayment, Person, Transaction } from "@/generated/prisma/client";

function toNumber(value: unknown): number {
  return typeof value === "object" && value !== null && "toNumber" in value
    ? (value as { toNumber: () => number }).toNumber()
    : Number(value);
}

export type DateRange = { start: Date; end: Date; label: string };

// Defaults use Manila's "today" (see lib/dates.ts) — the server runs in UTC,
// which would keep showing the previous day/cutoff until 8 AM Manila.
export function monthRange(reference: Date = manilaToday()): DateRange {
  const d = dayjs(reference);
  return {
    start: d.startOf("month").toDate(),
    end: d.endOf("month").toDate(),
    label: d.format("MMMM"),
  };
}

/**
 * Salary lands semi-monthly (1-15, 16-end) — matches the "Cutoff" column in
 * the source spreadsheet — but budget targets and reports are tracked per
 * full calendar month there, so this is only used for the "days left /
 * which cutoff we're in" hint, not for KPI aggregation.
 */
// Labeled "1-15" / "16-end" (matching how the family names them in their own
// spreadsheet), but day 15 itself actually belongs to the second bucket —
// salary reliably lands ON the 15th and funds spending through month-end, per
// the family's own ledger (day-15 entries are filed under "16-31 Cutoff" there)
// and their stated rule: money received in a 16-31 cutoff funds the next
// month's 1-15 spending, and money received in a 1-15 cutoff funds that same
// month's 15-31 spending. So the real boundary is day <= 14 vs day >= 15.
//
// Salary doesn't always land on schedule though — sometimes it comes a few
// days early. A CutoffAdvance row moves a cutoff's start earlier (e.g. the
// "16-31" cutoff starting on the 13th instead of the 15th); the cutoff before
// it then ends the day before. Use getCurrentCutoff() to get the real current
// cutoff with those early starts applied.

export type CutoffScope = "first-half" | "second-half";

export type CutoffInfo = DateRange & {
  /** Which half's budget targets apply (firstHalfTarget vs the rest). */
  scope: CutoffScope;
  /** "1-15" / "16-30" — the cutoff's name, independent of any early start. */
  shortLabel: string;
  /** The normal start of this cutoff (the 1st or the 15th). */
  boundary: Date;
  /** True when this cutoff started earlier than its normal start. */
  advanced: boolean;
};

export type CutoffAdvanceRow = { boundary: Date; startsOn: Date };

/** Normal start (1st or 15th) of the cutoff a date falls in, ignoring early starts. */
export function naturalCutoffStart(date: Date): Date {
  const d = dayjs(date);
  return (d.date() <= 14 ? d.startOf("month") : d.startOf("month").date(15)).toDate();
}

/** Normal start of the cutoff right after the one starting at `boundary`. */
export function nextCutoffBoundary(boundary: Date): Date {
  const b = dayjs(boundary).startOf("day");
  return (b.date() === 1 ? b.date(15) : b.add(1, "month").startOf("month")).toDate();
}

export function describeCutoff(boundary: Date): {
  scope: CutoffScope;
  shortLabel: string;
  label: string;
  naturalEnd: Date;
} {
  const b = dayjs(boundary).startOf("day");
  const month = b.format("MMMM");
  if (b.date() === 1) {
    return { scope: "first-half", shortLabel: "1-15", label: `${month} 1-15`, naturalEnd: b.date(14).endOf("day").toDate() };
  }
  const last = b.endOf("month").format("D");
  return { scope: "second-half", shortLabel: `16-${last}`, label: `${month} 16-${last}`, naturalEnd: b.endOf("month").toDate() };
}

/** Pure: the cutoff `reference` falls in, with any early starts applied. */
export function resolveCutoff(reference: Date, advances: CutoffAdvanceRow[]): CutoffInfo {
  const ref = dayjs(reference);
  const earlyStartFor = (boundary: Date) => {
    const hit = advances.find((a) => dayjs(a.boundary).isSame(boundary, "day"));
    return hit ? dayjs(hit.startsOn).startOf("day") : null;
  };

  let boundary = naturalCutoffStart(reference);
  // The next cutoff may already have started early (salary came in already).
  const nextEarly = earlyStartFor(nextCutoffBoundary(boundary));
  if (nextEarly && !ref.isBefore(nextEarly)) boundary = nextCutoffBoundary(boundary);

  const info = describeCutoff(boundary);
  const ownEarly = earlyStartFor(boundary);
  const followingEarly = earlyStartFor(nextCutoffBoundary(boundary));
  return {
    start: (ownEarly ?? dayjs(boundary)).toDate(),
    end: followingEarly ? followingEarly.subtract(1, "millisecond").toDate() : info.naturalEnd,
    label: info.label,
    scope: info.scope,
    shortLabel: info.shortLabel,
    boundary,
    advanced: ownEarly !== null,
  };
}

/** The normal-schedule cutoff (no early starts). Prefer getCurrentCutoff(). */
export function cutoffRange(reference: Date = manilaToday()): CutoffInfo {
  return resolveCutoff(reference, []);
}

/** The real current cutoff, with any early starts (CutoffAdvance) applied. */
export async function getCurrentCutoff(reference: Date = manilaToday()): Promise<CutoffInfo> {
  const ref = dayjs(reference);
  const advances = await prisma.cutoffAdvance.findMany({
    where: {
      boundary: {
        gte: ref.subtract(2, "month").toDate(),
        lte: ref.add(2, "month").toDate(),
      },
    },
  });
  return resolveCutoff(reference, advances);
}

export type EarlySalarySuggestion = {
  /** YYYY-MM-DD — the day the salary landed; passed to advanceCutoff(). */
  startsOn: string;
  dateLabel: string;
  amount: number;
  accountNames: string[];
  nextLabel: string;
  daysEarly: number;
};

/**
 * Salary logged a few days before the next cutoff's normal start (the 1st or
 * the 15th) usually means it came in early — suggest starting the next cutoff
 * on that day instead of making the family remember Settings › Cutoff.
 * Returns null when there's nothing to suggest.
 */
export async function getEarlySalarySuggestion(
  cutoff: CutoffInfo,
  today: Date = manilaToday()
): Promise<EarlySalarySuggestion | null> {
  const next = dayjs(nextCutoffBoundary(cutoff.boundary));
  const t = dayjs(today);
  const daysToNext = next.diff(t, "day");
  if (daysToNext < 1 || daysToNext > 7) return null;

  const alreadyAdvanced = await prisma.cutoffAdvance.findUnique({ where: { boundary: next.toDate() } });
  if (alreadyAdvanced) return null;

  const from = dayjs(cutoff.start).isAfter(t.subtract(7, "day")) ? dayjs(cutoff.start) : t.subtract(7, "day");
  const salaries = await prisma.transaction.findMany({
    where: {
      entryType: "INCOME",
      isSalaryIncome: true,
      periodOverride: null,
      date: { gte: from.toDate(), lt: next.toDate() },
    },
    include: { account: true },
    orderBy: { date: "desc" },
  });
  if (salaries.length === 0) return null;

  const latest = dayjs(salaries[0].date);
  if (latest.date() === 1 || latest.date() === 15) return null;
  const sameDay = salaries.filter((s) => dayjs(s.date).isSame(latest, "day"));
  return {
    startsOn: latest.format("YYYY-MM-DD"),
    dateLabel: latest.isSame(t, "day") ? "today" : `on ${latest.format("MMM D")}`,
    amount: sameDay.reduce((s, tx) => s + toNumber(tx.amount), 0),
    accountNames: Array.from(new Set(sameDay.map((s) => s.account.name))),
    nextLabel: describeCutoff(next.toDate()).label,
    daysEarly: next.diff(latest, "day"),
  };
}

export async function getCutoffAdvances(): Promise<{ id: string; boundary: Date; startsOn: Date; label: string }[]> {
  const rows = await prisma.cutoffAdvance.findMany({
    where: { boundary: { gte: dayjs().subtract(3, "month").toDate() } },
    orderBy: { boundary: "desc" },
  });
  return rows.map((r) => ({ ...r, label: describeCutoff(r.boundary).label }));
}

// Loan due dates (and other "which cutoff is this due in" questions) group the
// plain, literal way — "1-15" means days 1 through 15 inclusive. Deliberately
// NOT the same boundary as cutoffRange() above, which shifts day 15 into the
// second half because that's when salary lands and starts funding the rest of
// the month. A bill due on the 15th still reads as "due within 1-15" to a
// human at a glance, so this uses its own literal grouping.
export function literalCutoffHalf(date: Date): "1-15" | "16-31" {
  return dayjs(date).date() <= 15 ? "1-15" : "16-31";
}

export type SerializedAccount = Omit<Account, "monthlyTarget" | "openingBalance"> & {
  monthlyTarget: number;
  openingBalance: number;
};

function serializeAccount(account: Account): SerializedAccount {
  return {
    ...account,
    monthlyTarget: toNumber(account.monthlyTarget),
    openingBalance: toNumber(account.openingBalance),
  };
}

export async function getAccountsWithBalances(): Promise<
  (SerializedAccount & { balance: number })[]
> {
  const [accounts, transactions] = await Promise.all([
    prisma.account.findMany({
      where: { archived: false },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.transaction.findMany(),
  ]);

  const balances = new Map<string, number>();
  for (const account of accounts) balances.set(account.id, toNumber(account.openingBalance));

  for (const tx of transactions) {
    const amount = toNumber(tx.amount);
    const add = (id: string | null, delta: number) => {
      if (!id) return;
      balances.set(id, (balances.get(id) ?? 0) + delta);
    };

    switch (tx.entryType) {
      case "INCOME":
      case "SAVINGS_DEPOSIT":
        add(tx.accountId, amount);
        break;
      case "EXPENSE":
      case "SAVINGS_WITHDRAW":
        add(tx.accountId, -amount);
        break;
      case "TRANSFER":
        add(tx.accountId, -amount);
        add(tx.toAccountId, amount);
        break;
    }
  }

  return accounts.map((account) => ({
    ...serializeAccount(account),
    balance: balances.get(account.id) ?? 0,
  }));
}

export async function getTotalBalance(): Promise<number> {
  const accounts = await getAccountsWithBalances();
  return accounts.reduce((sum, a) => sum + a.balance, 0);
}

export type MonthlyBalanceRow = {
  monthKey: string;
  label: string;
  balances: Record<string, number>;
};

/**
 * Account balances are a running total, never reset at month end (like a real bank
 * account) — there's no stored "closing balance" anywhere. This reconstructs what the
 * balance was as of the end of each past month by replaying transactions in date order
 * and snapshotting the running totals whenever a month boundary is crossed.
 */
export async function getMonthlyAccountBalanceHistory(): Promise<{
  accounts: SerializedAccount[];
  rows: MonthlyBalanceRow[];
}> {
  const [accounts, transactions] = await Promise.all([
    prisma.account.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.transaction.findMany({ orderBy: { date: "asc" } }),
  ]);

  const serialized = accounts.map(serializeAccount);
  if (transactions.length === 0) {
    return { accounts: serialized, rows: [] };
  }

  const running = new Map<string, number>();
  for (const a of accounts) running.set(a.id, toNumber(a.openingBalance));

  const apply = (tx: (typeof transactions)[number]) => {
    const amount = toNumber(tx.amount);
    const add = (id: string | null, delta: number) => {
      if (!id) return;
      running.set(id, (running.get(id) ?? 0) + delta);
    };
    switch (tx.entryType) {
      case "INCOME":
      case "SAVINGS_DEPOSIT":
        add(tx.accountId, amount);
        break;
      case "EXPENSE":
      case "SAVINGS_WITHDRAW":
        add(tx.accountId, -amount);
        break;
      case "TRANSFER":
        add(tx.accountId, -amount);
        add(tx.toAccountId, amount);
        break;
    }
  };

  const firstMonth = dayjs(transactions[0].date).startOf("month");
  const lastMonth = dayjs(manilaToday()).startOf("month");

  const rows: MonthlyBalanceRow[] = [];
  let txIndex = 0;
  let cursor = firstMonth;
  while (cursor.valueOf() <= lastMonth.valueOf()) {
    const monthEndMs = cursor.endOf("month").valueOf();
    while (txIndex < transactions.length && transactions[txIndex].date.getTime() <= monthEndMs) {
      apply(transactions[txIndex]);
      txIndex++;
    }
    rows.push({
      monthKey: cursor.format("YYYY-MM"),
      label: cursor.format("MMMM YYYY"),
      balances: Object.fromEntries(accounts.map((a) => [a.id, running.get(a.id) ?? 0])),
    });
    cursor = cursor.add(1, "month");
  }

  return { accounts: serialized, rows: rows.reverse() };
}

export type CategoryProgress = Omit<Category, "monthlyTarget" | "goalTarget" | "firstHalfTarget"> & {
  monthlyTarget: number;
  goalTarget: number;
  firstHalfTarget: number;
  /// The target to compare periodTotal against for whatever range was passed in —
  /// monthlyTarget for a full month, or the correct half (firstHalfTarget, or
  /// monthlyTarget - firstHalfTarget) when range is a single cutoff.
  periodTarget: number;
  periodTotal: number;
  allTimeTotal: number;
};

// Which cutoff/month a transaction counts toward — periodOverride when set
// (e.g. salary landing on the last day of a cutoff but meant for the next
// one), otherwise its real date. Never used for balance/running-total math,
// only for period-scoped summaries (Deposits, budget progress, etc).
function effectiveDate(tx: { date: Date; periodOverride: Date | null }): Date {
  return tx.periodOverride ?? tx.date;
}

export type TargetScope = "month" | "first-half" | "second-half";

function periodTargetFor(scope: TargetScope, monthlyTarget: number, firstHalfTarget: number): number {
  if (scope === "first-half") return firstHalfTarget;
  if (scope === "second-half") return monthlyTarget - firstHalfTarget;
  return monthlyTarget;
}

export async function getExpenseCategoriesWithProgress(
  range: DateRange = monthRange(),
  targetScope: TargetScope = "month"
): Promise<CategoryProgress[]> {
  const { start, end } = range;
  const categories = await prisma.category.findMany({
    where: { kind: "EXPENSE", archived: false },
    orderBy: { sortOrder: "asc" },
    include: {
      transactions: {
        where: { entryType: "EXPENSE" },
      },
    },
  });

  return categories.map(({ transactions, ...category }) => {
    let periodTotal = 0;
    let allTimeTotal = 0;
    for (const tx of transactions) {
      const amount = toNumber(tx.amount);
      allTimeTotal += amount;
      const d = effectiveDate(tx);
      if (d >= start && d <= end) periodTotal += amount;
    }
    const serialized = serializeCategory(category);
    const periodTarget = periodTargetFor(targetScope, serialized.monthlyTarget, serialized.firstHalfTarget);
    return { ...serialized, periodTotal, allTimeTotal, periodTarget };
  });
}

/** Archived categories (both kinds) — just enough to list them and offer Restore. */
export async function getArchivedCategories(): Promise<Pick<Category, "id" | "name" | "kind">[]> {
  return prisma.category.findMany({
    where: { archived: true },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    select: { id: true, name: true, kind: true },
  });
}

export async function getSavingsCategoriesWithProgress(
  range: DateRange = monthRange()
): Promise<CategoryProgress[]> {
  const { start, end } = range;
  const categories = await prisma.category.findMany({
    where: { kind: "SAVINGS", archived: false },
    orderBy: { sortOrder: "asc" },
    include: {
      transactions: {
        where: { entryType: { in: ["SAVINGS_DEPOSIT", "SAVINGS_WITHDRAW"] } },
      },
    },
  });

  return categories.map(({ transactions, ...category }) => {
    let periodTotal = 0;
    let allTimeTotal = 0;
    for (const tx of transactions) {
      const amount = toNumber(tx.amount);
      const signed = tx.entryType === "SAVINGS_WITHDRAW" ? -amount : amount;
      allTimeTotal += signed;
      const d = effectiveDate(tx);
      if (d >= start && d <= end) periodTotal += signed;
    }
    const serialized = serializeCategory(category);
    return { ...serialized, periodTotal, allTimeTotal, periodTarget: serialized.monthlyTarget };
  });
}

export async function getPeriodSummary(range: DateRange = monthRange()) {
  const { start, end } = range;
  // OR on periodOverride too — a transaction dated outside this range can still
  // count toward it (or vice versa: dated inside but overridden elsewhere), so
  // the DB fetch has to be a superset; effectiveDate() below decides for real.
  const transactions = await prisma.transaction.findMany({
    where: {
      isAdjustment: false,
      OR: [{ date: { gte: start, lte: end } }, { periodOverride: { gte: start, lte: end } }],
    },
  });

  let income = 0;
  let allIncome = 0;
  let expense = 0;
  let saved = 0;

  for (const tx of transactions) {
    const d = effectiveDate(tx);
    if (d < start || d > end) continue;
    const amount = toNumber(tx.amount);
    // "Deposits" is deliberately narrower than every INCOME transaction — it's
    // only real salary landing in an account. Interest, reimbursements, savings
    // withdrawn back into spending money, and one-off balance adjustments are
    // all logged as INCOME too (for correct account balances) but aren't what
    // the family means by "Deposits", so they're excluded here. allIncome is
    // every INCOME transaction, unfiltered — used for cash-flow math (e.g.
    // "extra money": real money in vs. real money out this period) where the
    // salary-only distinction doesn't apply, matching the family's own sheet.
    if (tx.entryType === "INCOME") {
      allIncome += amount;
      if (tx.isSalaryIncome) income += amount;
    }
    if (tx.entryType === "EXPENSE") expense += amount;
    if (tx.entryType === "SAVINGS_DEPOSIT") saved += amount;
    if (tx.entryType === "SAVINGS_WITHDRAW") saved -= amount;
  }

  return { income, allIncome, expense, saved };
}

// The family's own cutoff summary only ever tracks Maribank + Cash on Hand —
// their two "spending money" accounts. BPI Joint/BPI CC Payment are savings
// and credit-card-payment accounts respectively, deliberately excluded here
// (matches their sheet's "1-15 CUTOFF" tab, which has no BPI column at all).
export const SPENDING_ACCOUNT_NAMES = ["Maribank", "Cash on Hand"];

export type ExtraMoneyBreakdown = {
  spendingBalance: number;
  /// Sum of (target − spent) across every category that hasn't gone over its
  /// budget yet this period — money still earmarked for its own category,
  /// not free even though it's sitting in the account.
  categoryRemaining: number;
  /// Categories already over budget, excluded from categoryRemaining above —
  /// their overspend already came straight out of the real account balance,
  /// so reserving for them again would double count it.
  overBudgetCategories: CategoryProgress[];
  extraMoney: number;
};

/** "Extra Money" — real spendable cash right now: the actual current balance
 * of the spending-money accounts (Maribank + Cash on Hand — already reflects
 * every real deposit, expense, transfer, and fund like Daddy's ipon, with no
 * date-range reconstruction needed) minus whatever's still earmarked for
 * categories that haven't gone over their budget yet this period. Verified
 * directly against the family's own numbers. Pure function — pass in
 * getAccountsWithBalances() and getExpenseCategoriesWithProgress() results. */
export function computeExtraMoney(
  accounts: (SerializedAccount & { balance: number })[],
  expenseCategories: CategoryProgress[]
): ExtraMoneyBreakdown {
  const spendingBalance = accounts
    .filter((a) => SPENDING_ACCOUNT_NAMES.includes(a.name))
    .reduce((s, a) => s + a.balance, 0);
  const budgeted = expenseCategories.filter((c) => c.periodTarget > 0);
  const overBudgetCategories = budgeted.filter((c) => c.periodTotal > c.periodTarget);
  const categoryRemaining = budgeted
    .filter((c) => c.periodTotal <= c.periodTarget)
    .reduce((s, c) => s + (c.periodTarget - c.periodTotal), 0);
  return { spendingBalance, categoryRemaining, overBudgetCategories, extraMoney: spendingBalance - categoryRemaining };
}

export async function getPersonSpendBreakdown(
  range: DateRange = monthRange()
): Promise<Record<Person, number>> {
  const { start, end } = range;
  const transactions = await prisma.transaction.findMany({
    where: {
      entryType: "EXPENSE",
      isAdjustment: false,
      OR: [{ date: { gte: start, lte: end } }, { periodOverride: { gte: start, lte: end } }],
    },
  });

  const totals: Record<Person, number> = { JENNA: 0, KENNETH: 0, SHARED: 0 };
  for (const tx of transactions) {
    const d = effectiveDate(tx);
    if (d < start || d > end) continue;
    totals[tx.person] += toNumber(tx.amount);
  }
  return totals;
}

export type SerializedTransaction = Omit<Transaction, "amount"> & {
  amount: number;
  account: SerializedAccount;
  category: SerializedCategory | null;
  toAccount: SerializedAccount | null;
  /// Running total balance across all accounts right after this transaction. Only populated by getAllTransactions.
  runningBalance?: number;
};

export type SerializedCategory = Omit<Category, "monthlyTarget" | "goalTarget" | "firstHalfTarget"> & {
  monthlyTarget: number;
  goalTarget: number;
  firstHalfTarget: number;
};

function serializeTransaction<
  T extends Transaction & { account: Account; category: Category | null; toAccount: Account | null }
>(tx: T): SerializedTransaction {
  return {
    ...tx,
    amount: toNumber(tx.amount),
    account: serializeAccount(tx.account),
    category: tx.category ? serializeCategory(tx.category) : null,
    toAccount: tx.toAccount ? serializeAccount(tx.toAccount) : null,
  };
}

function serializeCategory(category: Category): SerializedCategory {
  return {
    ...category,
    monthlyTarget: toNumber(category.monthlyTarget),
    goalTarget: toNumber(category.goalTarget),
    firstHalfTarget: toNumber(category.firstHalfTarget),
  };
}

export async function getRecentTransactions(limit = 15): Promise<SerializedTransaction[]> {
  const transactions = await prisma.transaction.findMany({
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: { account: true, category: true, toAccount: true },
  });
  return transactions.map(serializeTransaction);
}

export async function getAllTransactions(filter?: {
  accountId?: string;
  categoryId?: string;
  entryType?: string;
  from?: Date;
  to?: Date;
}): Promise<SerializedTransaction[]> {
  const [transactions, accounts] = await Promise.all([
    prisma.transaction.findMany({
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: { account: true, category: true, toAccount: true },
    }),
    prisma.account.findMany(),
  ]);

  // Running balance is per-account (like a real bank statement line), computed
  // over the full, unfiltered history in date order, then read back out for
  // each transaction's own account — not one blended total across accounts.
  const balances = new Map<string, number>(accounts.map((a) => [a.id, toNumber(a.openingBalance)]));
  const balanceOf = (id: string) => balances.get(id) ?? 0;

  const withBalance = transactions.map((tx) => {
    const amount = toNumber(tx.amount);
    if (tx.entryType === "TRANSFER") {
      balances.set(tx.accountId, balanceOf(tx.accountId) - amount);
      if (tx.toAccountId) balances.set(tx.toAccountId, balanceOf(tx.toAccountId) + amount);
    } else if (tx.entryType === "INCOME" || tx.entryType === "SAVINGS_DEPOSIT") {
      balances.set(tx.accountId, balanceOf(tx.accountId) + amount);
    } else if (tx.entryType === "EXPENSE" || tx.entryType === "SAVINGS_WITHDRAW") {
      balances.set(tx.accountId, balanceOf(tx.accountId) - amount);
    }
    // A transfer viewed from the receiving account's list must show that
    // account's balance, not the sending account's.
    const runningBalance =
      tx.entryType === "TRANSFER" && tx.toAccountId && filter?.accountId === tx.toAccountId
        ? balanceOf(tx.toAccountId)
        : balanceOf(tx.accountId);
    return { ...serializeTransaction(tx), runningBalance };
  });

  const filtered = withBalance.filter((tx) => {
    if (filter?.accountId && tx.accountId !== filter.accountId && tx.toAccountId !== filter.accountId) {
      return false;
    }
    if (filter?.categoryId && tx.categoryId !== filter.categoryId) return false;
    if (filter?.entryType && tx.entryType !== filter.entryType) return false;
    // periodOverride-aware — a transaction dated outside from/to can still belong
    // here (e.g. salary dated the last day of a cutoff but meant for the next
    // one), matching how getPeriodSummary/getExpenseCategoriesWithProgress
    // already scope things. Without this, a period's drill-down list can miss
    // (or wrongly include) exactly the transactions its own total accounts for.
    if (filter?.from || filter?.to) {
      const d = effectiveDate(tx);
      if (filter.from && d < filter.from) return false;
      if (filter.to && d > filter.to) return false;
    }
    return true;
  });

  return filtered.reverse();
}

export async function getAllAccounts(): Promise<SerializedAccount[]> {
  const accounts = await prisma.account.findMany({ orderBy: { sortOrder: "asc" } });
  return accounts.map(serializeAccount);
}

export async function getAllCategories(): Promise<SerializedCategory[]> {
  const categories = await prisma.category.findMany({ orderBy: { sortOrder: "asc" } });
  return categories.map(serializeCategory);
}

export type SerializedLoanPayment = Omit<LoanPayment, "amount" | "remainingBalance"> & {
  amount: number;
  remainingBalance: number | null;
  account: SerializedAccount;
  category: SerializedCategory | null;
};

function serializeLoanPayment<
  T extends LoanPayment & { account: Account; category: Category | null }
>(loan: T): SerializedLoanPayment {
  return {
    ...loan,
    amount: toNumber(loan.amount),
    remainingBalance: loan.remainingBalance === null ? null : toNumber(loan.remainingBalance),
    account: serializeAccount(loan.account),
    category: loan.category ? serializeCategory(loan.category) : null,
  };
}

export type LoanPaymentMonthGroup = {
  monthKey: string;
  label: string;
  total: number;
  remainingBalance: number;
  payments: SerializedLoanPayment[];
};

/** All upcoming loan/bill installments, grouped by due-date month — soonest-due month first (needed by callers that pick "the nearest unpaid month"). Reverse the result if a caller wants newest-month-first display instead. */
export async function getLoanPaymentsByMonth(): Promise<LoanPaymentMonthGroup[]> {
  const loans = await prisma.loanPayment.findMany({
    orderBy: [{ dueDate: "asc" }, { sortOrder: "asc" }],
    include: { account: true, category: true },
  });

  const groups = new Map<string, LoanPaymentMonthGroup>();
  for (const loan of loans) {
    const serialized = serializeLoanPayment(loan);
    const monthKey = dayjs(loan.dueDate).format("YYYY-MM");
    let group = groups.get(monthKey);
    if (!group) {
      group = {
        monthKey,
        label: dayjs(loan.dueDate).format("MMMM YYYY"),
        total: 0,
        remainingBalance: 0,
        payments: [],
      };
      groups.set(monthKey, group);
    }
    // Excludes already-paid (checked) payments — "Upcoming Payments" should
    // reflect what's still owed this month, not what's already settled.
    if (!serialized.paid) group.total += serialized.amount;
    group.remainingBalance += serialized.remainingBalance ?? 0;
    group.payments.push(serialized);
  }

  return Array.from(groups.values());
}

// ---------------------------------------------------------------------------
// Net worth
// ---------------------------------------------------------------------------

/** Day key (YYYY-MM-DD) of a date the forms saved as UTC midnight. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type NetWorthDebt = {
  payee: string;
  remaining: number;
  /** Due date (YYYY-MM-DD) of the payment that remaining balance was entered on. */
  asOf: string;
};

/** What's still owed per loan as of `onOrBefore` (YYYY-MM-DD): for each payee, the
 * remaining balance from its latest payment due on or before that day that has one
 * entered. Payees with no remaining balance entered, or 0 left, aren't counted. */
function debtsAsOf(
  loans: { payee: string; dueDate: Date; remainingBalance: unknown }[],
  onOrBefore: string
): NetWorthDebt[] {
  const latest = new Map<string, NetWorthDebt>();
  for (const loan of loans) {
    if (loan.remainingBalance === null || loan.remainingBalance === undefined) continue;
    const due = dayKey(loan.dueDate);
    if (due > onOrBefore) continue;
    const prev = latest.get(loan.payee);
    if (!prev || due >= prev.asOf) latest.set(loan.payee, { payee: loan.payee, remaining: toNumber(loan.remainingBalance), asOf: due });
  }
  return [...latest.values()].filter((d) => d.remaining > 0).sort((a, b) => b.remaining - a.remaining);
}

export type NetWorthMonth = { monthKey: string; label: string; assets: number; debts: number; netWorth: number };

export async function getNetWorth(): Promise<{
  assets: number;
  debts: number;
  netWorth: number;
  accounts: (SerializedAccount & { balance: number })[];
  debtList: NetWorthDebt[];
  /** Oldest first; starts the month loan balances were first entered (so early
   * months don't look richer only because no debts were tracked yet), at most 12. */
  months: NetWorthMonth[];
  debtsTrackedSince: string | null;
}> {
  const [accounts, history, loans] = await Promise.all([
    getAccountsWithBalances(),
    getMonthlyAccountBalanceHistory(),
    prisma.loanPayment.findMany({
      where: { remainingBalance: { not: null } },
      select: { payee: true, dueDate: true, remainingBalance: true },
      orderBy: { dueDate: "asc" },
    }),
  ]);

  const today = dayKey(manilaToday());
  const debtList = debtsAsOf(loans, today);
  const assets = accounts.reduce((s, a) => s + a.balance, 0);
  const debts = debtList.reduce((s, d) => s + d.remaining, 0);

  const debtsTrackedSince = loans[0] ? dayKey(loans[0].dueDate).slice(0, 7) : null;
  const activeIds = new Set(accounts.map((a) => a.id));
  const months = history.rows
    .slice()
    .reverse()
    .filter((r) => !debtsTrackedSince || r.monthKey >= debtsTrackedSince)
    .slice(-12)
    .map((r) => {
      const isCurrent = r.monthKey === today.slice(0, 7);
      const monthEnd = isCurrent ? today : dayjs(`${r.monthKey}-01`).endOf("month").format("YYYY-MM-DD");
      // Same accounts as the headline (active ones) so the last bar equals it.
      const monthAssets = Object.entries(r.balances).reduce((s, [id, b]) => (activeIds.has(id) ? s + b : s), 0);
      const monthDebts = debtsAsOf(loans, monthEnd).reduce((s, d) => s + d.remaining, 0);
      return {
        monthKey: r.monthKey,
        label: dayjs(`${r.monthKey}-01`).format("MMM YYYY"),
        assets: isCurrent ? assets : monthAssets,
        debts: monthDebts,
        netWorth: (isCurrent ? assets : monthAssets) - monthDebts,
      };
    });

  return { assets, debts, netWorth: assets - debts, accounts, debtList, months, debtsTrackedSince };
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export type CalendarDay = {
  date: string; // YYYY-MM-DD
  spent: number;
  income: number;
  hasSalary: boolean;
  billsDue: number;
  billsUnpaid: number;
};

/** One month of daily totals for the History calendar. Spent = expenses, income =
 * income; transfers, savings moves and balance adjustments aren't counted. Bills
 * are loan payments due that day. */
export async function getCalendarMonth(monthKey: string): Promise<{
  days: CalendarDay[];
  spent: number;
  income: number;
  bills: SerializedLoanPayment[];
}> {
  const start = new Date(`${monthKey}-01T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const [transactions, loans] = await Promise.all([
    prisma.transaction.findMany({
      where: { date: { gte: start, lt: end }, isAdjustment: false, entryType: { in: ["EXPENSE", "INCOME"] } },
      select: { date: true, entryType: true, amount: true, isSalaryIncome: true },
    }),
    prisma.loanPayment.findMany({
      where: { dueDate: { gte: start, lt: end } },
      orderBy: [{ dueDate: "asc" }, { sortOrder: "asc" }],
      include: { account: true, category: true },
    }),
  ]);

  const byDay = new Map<string, CalendarDay>();
  const day = (key: string) => {
    let d = byDay.get(key);
    if (!d) {
      d = { date: key, spent: 0, income: 0, hasSalary: false, billsDue: 0, billsUnpaid: 0 };
      byDay.set(key, d);
    }
    return d;
  };

  let spent = 0;
  let income = 0;
  for (const tx of transactions) {
    const d = day(dayKey(tx.date));
    const amount = toNumber(tx.amount);
    if (tx.entryType === "EXPENSE") {
      d.spent += amount;
      spent += amount;
    } else {
      d.income += amount;
      income += amount;
      if (tx.isSalaryIncome) d.hasSalary = true;
    }
  }
  for (const loan of loans) {
    const d = day(dayKey(loan.dueDate));
    d.billsDue++;
    if (!loan.paid) d.billsUnpaid++;
  }

  return {
    days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    spent,
    income,
    bills: loans.map(serializeLoanPayment),
  };
}
