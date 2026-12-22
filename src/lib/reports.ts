import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { manilaToday } from "@/lib/dates";
import { describeCutoff, naturalCutoffStart, nextCutoffBoundary, type CutoffScope } from "@/lib/queries";
import type { Person } from "@/generated/prisma/client";

/**
 * Everything the Reports > Insights tab shows, computed in one pass over the
 * selected window. Budget comparisons use each category's *current* targets —
 * targets aren't versioned, so a target changed last month is applied to older
 * cutoffs too (the page says so).
 */

export const REPORT_RANGES = [3, 6, 12] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

export function parseReportRange(value: string | undefined): ReportRange {
  const n = Number(value);
  return (REPORT_RANGES as readonly number[]).includes(n) ? (n as ReportRange) : 6;
}

function toNumber(value: unknown): number {
  return typeof value === "object" && value !== null && "toNumber" in value
    ? (value as { toNumber: () => number }).toNumber()
    : Number(value);
}

/**
 * Savings funds that are really pass-through money, not savings — e.g. "CC for
 * payment" is filled and emptied every month to pay the credit card. Counting
 * them made the savings rate negative and every card payment look like
 * "tapping savings", so Reports leaves them out entirely. Matched by name
 * (case-insensitive), like SPENDING_ACCOUNT_NAMES in queries.ts.
 */
export const PASS_THROUGH_SAVINGS_FUNDS = ["CC for payment"];
const isPassThrough = (name: string) =>
  PASS_THROUGH_SAVINGS_FUNDS.some((n) => n.toLowerCase() === name.trim().toLowerCase());

/** Share of a target at which a cutoff counts as "near the limit" (matches the Categories page). */
const NEAR_RATIO = 0.85;
/** "First days of a cutoff" window for the front-loading check. */
const FRONT_DAYS = 3;

export type CellStatus = "over" | "near" | "ok" | "unbudgeted" | "none";

export type ReportCutoff = {
  key: string;
  label: string;
  shortLabel: string;
  start: string;
  end: string;
  scope: CutoffScope;
  complete: boolean;
};

export type ReportMonth = {
  key: string;
  label: string;
  shortLabel: string;
  complete: boolean;
  income: number;
  salary: number;
  expense: number;
  savingsIn: number;
  savingsOut: number;
  /** Deposits minus withdrawals. */
  netSaved: number;
  /** Income left after expenses and net savings — negative means the month ran on old money. */
  leftOver: number;
  /** netSaved / income, or null with no income. */
  savingsRate: number | null;
};

export type CategoryCell = { spent: number; target: number; ratio: number | null; status: CellStatus };

export type CategoryReport = {
  id: string;
  name: string;
  archived: boolean;
  monthlyTarget: number;
  totalSpent: number;
  /** Average per completed month (falls back to the whole window when none is complete yet). */
  avgPerMonth: number;
  /** Completed cutoffs that had a target. */
  cutoffsBudgeted: number;
  cutoffsOver: number;
  cutoffsNear: number;
  overRate: number;
  totalOverspend: number;
  worstOver: { label: string; amount: number } | null;
  /** Consecutive completed cutoffs over budget, counting back from the latest. */
  streak: number;
  monthsBudgeted: number;
  monthsOver: number;
  /** Realistic monthly target, offered when the category is chronically over. */
  suggestedTarget: number | null;
  current: CategoryCell | null;
  cells: CategoryCell[];
};

export type Insight = { tone: "bad" | "warn" | "good" | "info"; title: string; detail: string };

export type ExpenseItem = {
  id: string;
  date: string;
  amount: number;
  note: string | null;
  category: string | null;
  person: Person;
};

export type FrequentExpense = { note: string; count: number; total: number; average: number; category: string | null };

export type SavingsFundReport = {
  id: string;
  name: string;
  deposits: number;
  withdrawals: number;
  withdrawalCount: number;
  net: number;
  balance: number;
  goal: number;
};

export type LoanReport = {
  dueCount: number;
  paidCount: number;
  paidLateCount: number;
  overdue: { id: string; payee: string; dueDate: string; amount: number }[];
  dueTotal: number;
  paidTotal: number;
};

export type CategoryMove = { name: string; current: number; previous: number; delta: number };

/** "Am I spending more than last time?" — the current period so far against the
 * same number of days of the previous one, so a Wednesday isn't compared to a
 * whole week. */
export type PeriodComparison = {
  key: "week" | "cutoff" | "month";
  title: string;
  currentLabel: string;
  previousLabel: string;
  days: number;
  current: number;
  previous: number;
  /** The whole previous period, for context. */
  previousFull: number;
  /** (current - previous) / previous, or null when previous is 0. */
  change: number | null;
  /** Biggest category increases/decreases, largest absolute change first. */
  movers: CategoryMove[];
};

export type WeekTotal = { label: string; start: string; total: number; current: boolean };

export type ReportData = {
  range: ReportRange;
  comparisons: PeriodComparison[];
  weeklyTrend: WeekTotal[];
  rangeLabel: string;
  months: ReportMonth[];
  cutoffs: ReportCutoff[];
  categories: CategoryReport[];
  totals: {
    income: number;
    expense: number;
    netSaved: number;
    savingsRate: number | null;
    avgMonthlyExpense: number;
    avgDailyExpense: number;
    /** Share of budgeted category-cutoffs that stayed within target. */
    hitRate: number | null;
    budgetedCells: number;
    overCells: number;
    totalOverspend: number;
    unbudgetedSpend: number;
  };
  weekdays: { day: string; total: number; count: number }[];
  frontLoading: { share: number; cutoffs: number } | null;
  topExpenses: ExpenseItem[];
  frequent: FrequentExpense[];
  savings: SavingsFundReport[];
  loans: LoanReport;
  insights: Insight[];
};

type CutoffWindow = ReportCutoff & { startMs: number; endMs: number };

/** Cutoffs from `from` through today, with any early starts (CutoffAdvance) applied. */
function buildCutoffs(from: dayjs.Dayjs, todayStart: dayjs.Dayjs, advances: { boundary: Date; startsOn: Date }[]) {
  const earlyStart = (boundary: Date) => {
    const hit = advances.find((a) => dayjs(a.boundary).isSame(boundary, "day"));
    return hit ? dayjs(hit.startsOn).startOf("day") : null;
  };
  const todayEnd = todayStart.endOf("day");
  const out: CutoffWindow[] = [];
  let boundary = naturalCutoffStart(from.toDate());
  for (let guard = 0; guard < 60; guard++) {
    const start = earlyStart(boundary) ?? dayjs(boundary);
    if (start.isAfter(todayEnd)) break;
    const info = describeCutoff(boundary);
    const next = nextCutoffBoundary(boundary);
    const nextEarly = earlyStart(next);
    const end = nextEarly ? nextEarly.subtract(1, "millisecond") : dayjs(info.naturalEnd);
    const b = dayjs(boundary);
    out.push({
      key: b.format("YYYY-MM-DD"),
      label: info.label,
      shortLabel: `${b.format("MMM")} ${info.shortLabel}`,
      start: start.toISOString(),
      end: end.toISOString(),
      startMs: start.valueOf(),
      endMs: end.valueOf(),
      scope: info.scope,
      complete: end.isBefore(todayStart),
    });
    boundary = next;
  }
  return out;
}

function cellFor(spent: number, target: number): CategoryCell {
  if (target <= 0) return { spent, target, ratio: null, status: spent > 0 ? "unbudgeted" : "none" };
  const ratio = spent / target;
  return { spent, target, ratio, status: ratio > 1 ? "over" : ratio >= NEAR_RATIO ? "near" : "ok" };
}

const peso = (n: number) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(n);
const FULL_DAY: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};
const pct = (n: number) => `${Math.round(n * 100)}%`;

export async function getReportData(range: ReportRange): Promise<ReportData> {
  const todayStart = dayjs(manilaToday()).startOf("day");
  const todayEnd = todayStart.endOf("day");
  const rangeStart = todayStart.startOf("month").subtract(range - 1, "month");

  const advances = await prisma.cutoffAdvance.findMany({
    where: { boundary: { gte: rangeStart.subtract(1, "month").toDate(), lte: todayEnd.add(1, "month").toDate() } },
  });
  const cutoffs = buildCutoffs(rangeStart, todayStart, advances);
  // The first cutoff can start a few days before the 1st (early salary).
  // Also reach back 10 weeks for the week-over-week comparison and 8-week trend,
  // which don't depend on the selected range.
  const fetchStart = dayjs(
    Math.min(rangeStart.valueOf(), cutoffs[0]?.startMs ?? rangeStart.valueOf(), todayStart.subtract(70, "day").valueOf())
  );

  const [categories, transactions, savingsTotals, loans] = await Promise.all([
    prisma.category.findMany({ orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] }),
    prisma.transaction.findMany({
      where: {
        entryType: { not: "TRANSFER" },
        isAdjustment: false,
        OR: [
          { date: { gte: fetchStart.toDate(), lte: todayEnd.toDate() } },
          { periodOverride: { gte: fetchStart.toDate(), lte: todayEnd.toDate() } },
        ],
      },
      include: { category: { select: { name: true } } },
    }),
    prisma.transaction.groupBy({
      by: ["categoryId", "entryType"],
      where: { entryType: { in: ["SAVINGS_DEPOSIT", "SAVINGS_WITHDRAW"] }, categoryId: { not: null } },
      _sum: { amount: true },
    }),
    prisma.loanPayment.findMany({
      where: { dueDate: { gte: rangeStart.toDate(), lte: todayEnd.toDate() } },
      include: { transaction: { select: { date: true } } },
    }),
  ]);

  // ---- Months -------------------------------------------------------------
  const months: ReportMonth[] = Array.from({ length: range }, (_, i) => {
    const m = rangeStart.add(i, "month");
    return {
      key: m.format("YYYY-MM"),
      label: m.format("MMMM YYYY"),
      shortLabel: m.format("MMM"),
      complete: m.endOf("month").isBefore(todayStart),
      income: 0,
      salary: 0,
      expense: 0,
      savingsIn: 0,
      savingsOut: 0,
      netSaved: 0,
      leftOver: 0,
      savingsRate: null,
    };
  });
  const monthByKey = new Map(months.map((m) => [m.key, m]));

  const cutoffIndexOf = (ms: number) => cutoffs.findIndex((c) => ms >= c.startMs && ms <= c.endMs);

  // category id -> per-cutoff spend, per-month spend
  const catCutoffSpend = new Map<string, number[]>();
  const catMonthSpend = new Map<string, Map<string, number>>();
  const cutoffExpense = cutoffs.map(() => 0);
  const cutoffFrontExpense = cutoffs.map(() => 0);
  const weekdayTotals = Array.from({ length: 7 }, () => ({ total: 0, count: 0 }));
  const expenses: ExpenseItem[] = [];
  /** Every expense fetched, even before the selected range — for the period comparisons. */
  const allExpenses: ExpenseItem[] = [];
  const savingsRange = new Map<string, { deposits: number; withdrawals: number; withdrawalCount: number }>();
  const passThroughIds = new Set(categories.filter((c) => c.kind === "SAVINGS" && isPassThrough(c.name)).map((c) => c.id));

  for (const tx of transactions) {
    const effective = dayjs(tx.periodOverride ?? tx.date);
    const ms = effective.valueOf();
    const inWindow = ms >= rangeStart.valueOf() && ms <= todayEnd.valueOf();
    const month = inWindow ? monthByKey.get(effective.format("YYYY-MM")) : undefined;
    const amount = toNumber(tx.amount);

    if (tx.entryType === "INCOME" && month) {
      month.income += amount;
      if (tx.isSalaryIncome) month.salary += amount;
    }

    if (
      (tx.entryType === "SAVINGS_DEPOSIT" || tx.entryType === "SAVINGS_WITHDRAW") &&
      month &&
      !(tx.categoryId && passThroughIds.has(tx.categoryId))
    ) {
      const deposit = tx.entryType === "SAVINGS_DEPOSIT";
      if (deposit) month.savingsIn += amount;
      else month.savingsOut += amount;
      if (tx.categoryId) {
        const s = savingsRange.get(tx.categoryId) ?? { deposits: 0, withdrawals: 0, withdrawalCount: 0 };
        if (deposit) s.deposits += amount;
        else {
          s.withdrawals += amount;
          s.withdrawalCount += 1;
        }
        savingsRange.set(tx.categoryId, s);
      }
    }

    if (tx.entryType !== "EXPENSE") continue;

    allExpenses.push({
      id: tx.id,
      date: tx.date.toISOString(),
      amount,
      note: tx.particulars,
      category: tx.category?.name ?? null,
      person: tx.person,
    });

    const ci = cutoffIndexOf(ms);
    if (ci !== -1) {
      cutoffExpense[ci] += amount;
      if (ms < dayjs(cutoffs[ci].startMs).add(FRONT_DAYS, "day").valueOf()) cutoffFrontExpense[ci] += amount;
      if (tx.categoryId) {
        const arr = catCutoffSpend.get(tx.categoryId) ?? cutoffs.map(() => 0);
        arr[ci] += amount;
        catCutoffSpend.set(tx.categoryId, arr);
      }
    }

    if (!month) continue;
    month.expense += amount;
    if (tx.categoryId) {
      const m = catMonthSpend.get(tx.categoryId) ?? new Map<string, number>();
      m.set(month.key, (m.get(month.key) ?? 0) + amount);
      catMonthSpend.set(tx.categoryId, m);
    }
    // Weekday by the real date (when the money actually went out).
    const wd = dayjs(tx.date).day();
    weekdayTotals[wd].total += amount;
    weekdayTotals[wd].count += 1;
    expenses.push({
      id: tx.id,
      date: tx.date.toISOString(),
      amount,
      note: tx.particulars,
      category: tx.category?.name ?? null,
      person: tx.person,
    });
  }

  for (const m of months) {
    m.netSaved = m.savingsIn - m.savingsOut;
    m.leftOver = m.income - m.expense - m.netSaved;
    m.savingsRate = m.income > 0 ? m.netSaved / m.income : null;
  }

  // ---- Categories -----------------------------------------------------------
  const completedMonths = months.filter((m) => m.complete);
  const categoryReports: CategoryReport[] = categories
    .filter((c) => c.kind === "EXPENSE" && (!c.archived || catCutoffSpend.has(c.id) || catMonthSpend.has(c.id)))
    .map((c) => {
      const monthlyTarget = toNumber(c.monthlyTarget);
      const firstHalf = toNumber(c.firstHalfTarget);
      const spendByCutoff = catCutoffSpend.get(c.id) ?? cutoffs.map(() => 0);
      const cells = cutoffs.map((co, i) =>
        cellFor(spendByCutoff[i], co.scope === "first-half" ? firstHalf : monthlyTarget - firstHalf)
      );

      let cutoffsBudgeted = 0;
      let cutoffsOver = 0;
      let cutoffsNear = 0;
      let totalOverspend = 0;
      let worstOver: CategoryReport["worstOver"] = null;
      cells.forEach((cell, i) => {
        if (cell.status === "over") {
          const over = cell.spent - cell.target;
          totalOverspend += over;
          if (!worstOver || over > worstOver.amount) worstOver = { label: cutoffs[i].label, amount: over };
        }
        if (!cutoffs[i].complete || cell.target <= 0) return;
        cutoffsBudgeted += 1;
        if (cell.status === "over") cutoffsOver += 1;
        if (cell.status === "near") cutoffsNear += 1;
      });

      let streak = 0;
      for (let i = cutoffs.length - 1; i >= 0; i--) {
        if (!cutoffs[i].complete) continue;
        if (cells[i].status === "over") streak += 1;
        else break;
      }

      const monthSpend = catMonthSpend.get(c.id) ?? new Map<string, number>();
      const totalSpent = Array.from(monthSpend.values()).reduce((s, v) => s + v, 0);
      const completedSpend = completedMonths.reduce((s, m) => s + (monthSpend.get(m.key) ?? 0), 0);
      const avgPerMonth = completedMonths.length > 0 ? completedSpend / completedMonths.length : totalSpent;
      const monthsBudgeted = monthlyTarget > 0 ? completedMonths.length : 0;
      const monthsOver =
        monthlyTarget > 0 ? completedMonths.filter((m) => (monthSpend.get(m.key) ?? 0) > monthlyTarget).length : 0;

      const overRate = cutoffsBudgeted > 0 ? cutoffsOver / cutoffsBudgeted : 0;
      const suggestedTarget =
        overRate >= 0.5 && cutoffsOver >= 2 && avgPerMonth > monthlyTarget ? Math.ceil(avgPerMonth / 100) * 100 : null;

      const currentIndex = cutoffs.findIndex((co) => !co.complete);
      return {
        id: c.id,
        name: c.name,
        archived: c.archived,
        monthlyTarget,
        totalSpent,
        avgPerMonth,
        cutoffsBudgeted,
        cutoffsOver,
        cutoffsNear,
        overRate,
        totalOverspend,
        worstOver,
        streak,
        monthsBudgeted,
        monthsOver,
        suggestedTarget,
        current: currentIndex === -1 ? null : cells[currentIndex],
        cells,
      };
    });

  // ---- Totals ---------------------------------------------------------------
  const sum = (f: (m: ReportMonth) => number) => months.reduce((s, m) => s + f(m), 0);
  const income = sum((m) => m.income);
  const expense = sum((m) => m.expense);
  const netSaved = sum((m) => m.netSaved);
  const budgetedCells = categoryReports.reduce((s, c) => s + c.cutoffsBudgeted, 0);
  const overCells = categoryReports.reduce((s, c) => s + c.cutoffsOver, 0);
  const daysElapsed = Math.max(1, todayStart.diff(rangeStart, "day") + 1);
  const unbudgetedSpend = categoryReports.filter((c) => c.monthlyTarget <= 0).reduce((s, c) => s + c.totalSpent, 0);

  const totals: ReportData["totals"] = {
    income,
    expense,
    netSaved,
    savingsRate: income > 0 ? netSaved / income : null,
    avgMonthlyExpense:
      completedMonths.length > 0 ? completedMonths.reduce((s, m) => s + m.expense, 0) / completedMonths.length : expense,
    avgDailyExpense: expense / daysElapsed,
    hitRate: budgetedCells > 0 ? (budgetedCells - overCells) / budgetedCells : null,
    budgetedCells,
    overCells,
    totalOverspend: categoryReports.reduce((s, c) => s + c.totalOverspend, 0),
    unbudgetedSpend,
  };

  // ---- Patterns -------------------------------------------------------------
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // Monday-first reads more naturally for a work-week household.
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ day: weekdayNames[d], ...weekdayTotals[d] }));

  const frontSamples = cutoffs
    .map((c, i) => ({ c, total: cutoffExpense[i], front: cutoffFrontExpense[i] }))
    .filter((x) => x.c.complete && x.total > 0);
  const frontLoading =
    frontSamples.length > 0
      ? { share: frontSamples.reduce((s, x) => s + x.front / x.total, 0) / frontSamples.length, cutoffs: frontSamples.length }
      : null;

  const topExpenses = [...expenses].sort((a, b) => b.amount - a.amount).slice(0, 10);

  const groups = new Map<string, { note: string; count: number; total: number; categories: Map<string, number> }>();
  for (const e of expenses) {
    const note = e.note?.trim();
    if (!note) continue;
    const key = note.toLowerCase();
    const g = groups.get(key) ?? { note, count: 0, total: 0, categories: new Map<string, number>() };
    g.count += 1;
    g.total += e.amount;
    if (e.category) g.categories.set(e.category, (g.categories.get(e.category) ?? 0) + 1);
    groups.set(key, g);
  }
  const frequent: FrequentExpense[] = Array.from(groups.values())
    .filter((g) => g.count >= 2)
    .sort((a, b) => b.count - a.count || b.total - a.total)
    .slice(0, 8)
    .map((g) => ({
      note: g.note,
      count: g.count,
      total: g.total,
      average: g.total / g.count,
      category: Array.from(g.categories.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    }));

  // ---- Savings --------------------------------------------------------------
  const balances = new Map<string, number>();
  for (const row of savingsTotals) {
    if (!row.categoryId) continue;
    const amt = toNumber(row._sum.amount ?? 0);
    balances.set(row.categoryId, (balances.get(row.categoryId) ?? 0) + (row.entryType === "SAVINGS_DEPOSIT" ? amt : -amt));
  }
  const savings: SavingsFundReport[] = categories
    .filter((c) => c.kind === "SAVINGS" && !passThroughIds.has(c.id) && (!c.archived || savingsRange.has(c.id)))
    .map((c) => {
      const r = savingsRange.get(c.id) ?? { deposits: 0, withdrawals: 0, withdrawalCount: 0 };
      return {
        id: c.id,
        name: c.name,
        ...r,
        net: r.deposits - r.withdrawals,
        balance: balances.get(c.id) ?? 0,
        goal: toNumber(c.goalTarget),
      };
    });

  // ---- Loans ----------------------------------------------------------------
  const loanReport: LoanReport = {
    dueCount: loans.length,
    paidCount: loans.filter((l) => l.paid).length,
    paidLateCount: loans.filter(
      (l) => l.paid && l.transaction && dayjs(l.transaction.date).startOf("day").isAfter(dayjs(l.dueDate).startOf("day"))
    ).length,
    overdue: loans
      .filter((l) => !l.paid && dayjs(l.dueDate).isBefore(todayStart))
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
      .map((l) => ({ id: l.id, payee: l.payee, dueDate: l.dueDate.toISOString(), amount: toNumber(l.amount) })),
    dueTotal: loans.reduce((s, l) => s + toNumber(l.amount), 0),
    paidTotal: loans.filter((l) => l.paid).reduce((s, l) => s + toNumber(l.amount), 0),
  };

  // ---- Period comparisons (by real date — when the money actually went out) --
  const spendBetween = (from: dayjs.Dayjs, to: dayjs.Dayjs) => {
    const a = from.valueOf();
    const b = to.valueOf();
    return allExpenses.filter((e) => {
      const t = dayjs(e.date).valueOf();
      return t >= a && t <= b;
    });
  };
  const total = (list: ExpenseItem[]) => list.reduce((s, e) => s + e.amount, 0);
  const byCategory = (list: ExpenseItem[]) => {
    const m = new Map<string, number>();
    for (const e of list) m.set(e.category ?? "Uncategorized", (m.get(e.category ?? "Uncategorized") ?? 0) + e.amount);
    return m;
  };
  const compare = (
    key: PeriodComparison["key"],
    title: string,
    curStart: dayjs.Dayjs,
    prevStart: dayjs.Dayjs,
    prevEnd: dayjs.Dayjs,
    curLabel: string,
    prevLabel: string
  ): PeriodComparison => {
    const days = todayStart.diff(curStart.startOf("day"), "day") + 1;
    // Same number of days into the previous period, never past its end.
    const prevToDate = dayjs(Math.min(prevStart.startOf("day").add(days - 1, "day").endOf("day").valueOf(), prevEnd.valueOf()));
    const cur = spendBetween(curStart, todayEnd);
    const prev = spendBetween(prevStart, prevToDate);
    const curCats = byCategory(cur);
    const prevCats = byCategory(prev);
    const names = new Set([...curCats.keys(), ...prevCats.keys()]);
    const movers = Array.from(names)
      .map((name) => {
        const c = curCats.get(name) ?? 0;
        const p = prevCats.get(name) ?? 0;
        return { name, current: c, previous: p, delta: c - p };
      })
      .filter((m) => Math.abs(m.delta) >= 1)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 5);
    const current = total(cur);
    const previous = total(prev);
    return {
      key,
      title,
      currentLabel: curLabel,
      previousLabel: prevLabel,
      days,
      current,
      previous,
      previousFull: total(spendBetween(prevStart, prevEnd)),
      change: previous > 0 ? (current - previous) / previous : null,
      movers,
    };
  };

  // Weeks start on Monday.
  const weekStart = todayStart.subtract((todayStart.day() + 6) % 7, "day");
  const prevWeekStart = weekStart.subtract(7, "day");
  const comparisons: PeriodComparison[] = [
    compare(
      "week",
      "This week vs last week",
      weekStart,
      prevWeekStart,
      weekStart.subtract(1, "millisecond"),
      `${weekStart.format("MMM D")} – ${todayStart.format("MMM D")}`,
      `${prevWeekStart.format("MMM D")} – ${prevWeekStart.add(6, "day").format("MMM D")}`
    ),
  ];
  const curCutoff = cutoffs[cutoffs.length - 1];
  const prevCutoff = cutoffs[cutoffs.length - 2];
  if (curCutoff && prevCutoff) {
    comparisons.push(
      compare(
        "cutoff",
        "This cutoff vs last cutoff",
        dayjs(curCutoff.startMs),
        dayjs(prevCutoff.startMs),
        dayjs(prevCutoff.endMs),
        curCutoff.label,
        prevCutoff.label
      )
    );
  }
  const monthStart = todayStart.startOf("month");
  const prevMonthStart = monthStart.subtract(1, "month");
  comparisons.push(
    compare(
      "month",
      "This month vs last month",
      monthStart,
      prevMonthStart,
      prevMonthStart.endOf("month"),
      monthStart.format("MMMM"),
      prevMonthStart.format("MMMM")
    )
  );

  const weeklyTrend: WeekTotal[] = Array.from({ length: 8 }, (_, i) => {
    const start = weekStart.subtract((7 - i) * 7, "day");
    const end = start.add(6, "day").endOf("day");
    return {
      label: start.format("MMM D"),
      start: start.toISOString(),
      total: total(spendBetween(start, end)),
      current: i === 7,
    };
  });

  // ---- Insights -------------------------------------------------------------
  const insights: Insight[] = [];

  const week = comparisons[0];
  if (week.change !== null && Math.abs(week.change) >= 0.1) {
    const up = week.change > 0;
    const top = week.movers.find((m) => (up ? m.delta > 0 : m.delta < 0));
    insights.push({
      tone: up ? "warn" : "good",
      title: `You've spent ${pct(Math.abs(week.change))} ${up ? "more" : "less"} this week than last week`,
      detail:
        `${peso(week.current)} so far vs ${peso(week.previous)} by the same day last week.` +
        (top ? ` Biggest ${up ? "jump" : "drop"}: ${top.name} (${up ? "+" : "−"}${peso(Math.abs(top.delta))}).` : ""),
    });
  }

  const chronic = categoryReports
    .filter((c) => c.cutoffsOver >= 2 && c.overRate >= 0.5)
    .sort((a, b) => b.overRate - a.overRate || b.totalOverspend - a.totalOverspend);
  for (const c of chronic.slice(0, 3)) {
    insights.push({
      tone: "bad",
      title: `${c.name} went over budget in ${c.cutoffsOver} of ${c.cutoffsBudgeted} cutoffs`,
      detail:
        `${peso(c.totalOverspend)} over in total.` +
        (c.suggestedTarget
          ? ` You actually spend about ${peso(c.avgPerMonth)} a month here — either cut back or raise the target to ${peso(c.suggestedTarget)} so the plan matches reality.`
          : ""),
    });
  }

  const streaky = categoryReports.filter((c) => c.streak >= 3 && !chronic.slice(0, 3).includes(c));
  for (const c of streaky.slice(0, 2)) {
    insights.push({
      tone: "warn",
      title: `${c.name} has been over budget ${c.streak} cutoffs in a row`,
      detail: "A streak like this usually means the target is too low or a habit has crept in.",
    });
  }

  if (totals.hitRate !== null) {
    insights.push({
      tone: totals.hitRate >= 0.85 ? "good" : totals.hitRate >= 0.7 ? "info" : "warn",
      title: `Budgets held ${pct(totals.hitRate)} of the time`,
      detail: `${totals.budgetedCells - totals.overCells} of ${totals.budgetedCells} category budgets across completed cutoffs stayed within target.`,
    });
  }

  const [prevMonth, lastMonth] = completedMonths.slice(-2);
  if (prevMonth && lastMonth && prevMonth.expense > 0) {
    const change = (lastMonth.expense - prevMonth.expense) / prevMonth.expense;
    if (Math.abs(change) >= 0.05) {
      insights.push({
        tone: change > 0 ? "warn" : "good",
        title: `Spending ${change > 0 ? "rose" : "fell"} ${pct(Math.abs(change))} in ${lastMonth.label.split(" ")[0]}`,
        detail: `${peso(lastMonth.expense)} vs ${peso(prevMonth.expense)} in ${prevMonth.label.split(" ")[0]}.`,
      });
    }
  }

  if (totals.savingsRate !== null) {
    insights.push({
      tone: totals.savingsRate >= 0.2 ? "good" : totals.savingsRate >= 0.1 ? "info" : "warn",
      title: `Savings rate: ${pct(totals.savingsRate)} of income`,
      detail:
        totals.savingsRate >= 0.2
          ? `${peso(netSaved)} put away net of withdrawals — keep it up.`
          : `${peso(netSaved)} put away net of withdrawals. A common goal is at least 20% of income.`,
    });
  }

  const withdrawals = savings.reduce((s, f) => s + f.withdrawals, 0);
  const withdrawalCount = savings.reduce((s, f) => s + f.withdrawalCount, 0);
  if (withdrawalCount > 0) {
    insights.push({
      tone: withdrawalCount >= 3 ? "warn" : "info",
      title: `Savings were tapped ${withdrawalCount} ${withdrawalCount === 1 ? "time" : "times"}`,
      detail: `${peso(withdrawals)} taken out of savings funds in this period.`,
    });
  }

  if (frontLoading && frontLoading.share >= 0.4) {
    insights.push({
      tone: "warn",
      title: `${pct(frontLoading.share)} of each cutoff's spending happens in the first ${FRONT_DAYS} days`,
      detail: "Money goes fast right after salary lands, which leaves less room for the rest of the cutoff.",
    });
  }

  if (unbudgetedSpend > 0 && expense > 0 && unbudgetedSpend / expense >= 0.1) {
    insights.push({
      tone: "warn",
      title: `${pct(unbudgetedSpend / expense)} of spending has no budget`,
      detail: `${peso(unbudgetedSpend)} went to categories without a target. Setting targets makes it visible.`,
    });
  }

  if (loanReport.overdue.length > 0) {
    insights.push({
      tone: "bad",
      title: `${loanReport.overdue.length} ${loanReport.overdue.length === 1 ? "payment is" : "payments are"} past due`,
      detail: `${peso(loanReport.overdue.reduce((s, l) => s + l.amount, 0))} still unpaid — see Loans.`,
    });
  }

  const topDay = [...weekdays].sort((a, b) => b.total - a.total)[0];
  if (topDay && topDay.total > 0 && expense > 0) {
    insights.push({
      tone: "info",
      title: `${FULL_DAY[topDay.day]} is your biggest spending day`,
      detail: `${pct(topDay.total / expense)} of all spending in this period happened on ${FULL_DAY[topDay.day]}s.`,
    });
  }

  const first = rangeStart;
  return {
    range,
    comparisons,
    weeklyTrend,
    rangeLabel: `${first.format("MMM YYYY")} – ${todayStart.format("MMM D, YYYY")}`,
    months,
    cutoffs: cutoffs.map(({ startMs: _s, endMs: _e, ...c }) => {
      void _s;
      void _e;
      return c;
    }),
    categories: categoryReports,
    totals,
    weekdays,
    frontLoading,
    topExpenses,
    frequent,
    savings,
    loans: loanReport,
    insights,
  };
}
