import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/format";
import { manilaTodayISO } from "@/lib/dates";
import { getReportData, type ReportRange } from "@/lib/reports";
import {
  getAccountsWithBalances,
  getCurrentCutoff,
  getExpenseCategoriesWithProgress,
  getLoanPaymentsByMonth,
  getNetWorth,
  computeExtraMoney,
} from "@/lib/queries";
import { periodProgress } from "@/lib/category-status";
import { buildLoansOverview, dueKey } from "@/lib/loans-overview";
import { checkAccountBalance } from "@/lib/actions/accounts";
import { createLoanPayment, toggleLoanPaymentPaid } from "@/lib/actions/loans";
import { recordActivity } from "@/lib/actions/activity";
import { transactionSnapshot } from "@/lib/activity-snapshots";
import { getDailyBrief } from "@/lib/brief";
import { manageMemory } from "@/lib/chat/memory";
import { matchAccount, matchCategory } from "@/lib/chat/tools";

/** Tools added for reports, loans, cleanup, balance checks and memory. Kept
 * apart from tools.ts, which chat.ts merges with these. */

const round = (n: number) => Math.round(n);
const pct = (n: number | null) => (n === null ? null : Math.round(n * 100));

export const moreToolDefinitions = [
  {
    type: "function",
    function: {
      name: "get_report",
      description:
        "Pull numbers from the Reports module (the last 3, 6 or 12 months). Use for: comparisons (this week vs last week, this cutoff vs last, this month vs last month, by the same day), overspending (which categories keep going over, by how much, suggested realistic targets), one category's history across cutoffs, cash flow (income vs expenses vs saved per month, savings rate), spending habits (busiest weekdays, most frequent expenses, biggest expenses, weekly trend, front-loading), savings fund activity, loan payment record (on time, late), and overall insights. Read the numbers from here; don't add them up yourself.",
      parameters: {
        type: "object",
        properties: {
          report: {
            type: "string",
            enum: ["insights", "compare", "overspending", "category", "cash_flow", "habits", "savings", "loans"],
            description: "Which report.",
          },
          months: { type: "number", enum: [3, 6, 12], description: "How far back. Default 3." },
          categoryName: { type: "string", description: "For report 'category': the expense category's name." },
        },
        required: ["report"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_net_worth",
      description:
        "Net worth: everything in the accounts minus what's still owed on loans (the latest remaining balance per loan), with the month-by-month trend.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "get_loans_overview",
      description:
        "Loans at a glance: each loan's remaining balance, monthly payment, % paid off and estimated payoff month; what's overdue, due this cutoff and next; total owed. Use for 'kailan matatapos', 'magkano pa utang', 'ano due ngayong cutoff'. For the full payment list use get_loan_payments.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "add_loan_payment",
      description:
        "Add an upcoming loan or bill payment. For a payee that already exists, the account, category, person, amount and note are copied from its latest payment unless given. Confirm the details with the user before calling.",
      parameters: {
        type: "object",
        properties: {
          payee: { type: "string", description: "Who it's paid to, e.g. 'RCBC'. Matched against existing payees." },
          dueDate: { type: "string", description: "YYYY-MM-DD." },
          amount: { type: "number", description: "Amount due. Optional for an existing payee." },
          remainingBalance: { type: "number", description: "Loan balance left after this payment, if known." },
          accountName: { type: "string", description: "Account it will be paid from." },
          categoryName: { type: "string", description: "Expense category it goes under when paid." },
          person: { type: "string", enum: ["JENNA", "KENNETH", "SHARED"] },
          note: { type: "string" },
        },
        required: ["payee", "dueDate"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "mark_loan_paid",
      description:
        "Mark an upcoming payment as paid. This also logs the expense from its account. Picks the payee's earliest unpaid payment unless dueDate is given. Only call after the user confirms which payment.",
      parameters: {
        type: "object",
        properties: {
          payee: { type: "string" },
          dueDate: { type: "string", description: "YYYY-MM-DD of the payment, when there's more than one unpaid." },
        },
        required: ["payee"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_account_balance",
      description:
        "Compare the real balance the user sees in their bank/e-wallet app with the app's balance for one account. With adjust false it only reports the difference. Call with adjust true only after the user says yes to adding a 'Balance adjustment' for the difference.",
      parameters: {
        type: "object",
        properties: {
          accountName: { type: "string" },
          realBalance: { type: "number", description: "The balance shown in the real bank/e-wallet app." },
          adjust: { type: "boolean", description: "Post a balance adjustment for the difference. Default false." },
        },
        required: ["accountName", "realBalance"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "can_we_afford",
      description:
        "'Kaya ba namin bilhin ito?' Checks a planned purchase against extra money, the category's remaining budget and unpaid bills due this cutoff, and gives a verdict.",
      parameters: {
        type: "object",
        properties: {
          amount: { type: "number" },
          categoryName: { type: "string", description: "Expense category it would go under, if known." },
          what: { type: "string", description: "What it is, for the answer." },
        },
        required: ["amount"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_uncategorized",
      description:
        "Expenses with no category, grouped by their note, with a suggested category for each group (from learned keywords and how similar expenses were categorized before). Use to help clean up.",
      parameters: {
        type: "object",
        properties: { days: { type: "number", description: "How far back. Default 90." } },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "categorize_transactions",
      description:
        "Set the expense category on several expenses at once (ids from get_uncategorized or find_transactions). Confirm the plan with the user before calling. Each change can be undone in Settings > Recent Actions.",
      parameters: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "string" } },
          categoryName: { type: "string" },
          learnKeyword: {
            type: "string",
            description: "A short word from the notes to remember for next time, so new ones get this category automatically.",
          },
        },
        required: ["ids", "categoryName"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_daily_brief",
      description: "Today's brief: yesterday's spending, this week vs last week, budgets near the limit, extra money per day, bills due soon, cleanup to do.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "manage_memory",
      description:
        "Remember something the family tells you to keep in mind (a habit, preference or rule, e.g. 'Jollibee is always Food', 'we get paid every 10th and 25th', 'don't suggest touching the Baby Fund'), list what's saved, or remove a note. Saved notes are given to you at the start of every chat.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["add", "remove", "list"] },
          content: { type: "string", description: "For add: the note, one short sentence. For remove: text to find it." },
          id: { type: "string", description: "For remove: the note id." },
        },
        required: ["action"],
      },
    },
  },
];

export const MORE_TOOL_NAMES = new Set(moreToolDefinitions.map((t) => t.function.name));

// ---------------------------------------------------------------------------

async function toolGetReport(args: { report: string; months?: number; categoryName?: string }) {
  const range = ([3, 6, 12].includes(Number(args.months)) ? Number(args.months) : 3) as ReportRange;
  const data = await getReportData(range);
  const base = { range: data.rangeLabel };

  switch (args.report) {
    case "compare":
      return {
        ...base,
        comparisons: data.comparisons.map((c) => ({
          title: c.title,
          current: `${c.currentLabel}: ${formatMoney(c.current)}`,
          previousSameDays: `${c.previousLabel} (first ${c.days} days): ${formatMoney(c.previous)}`,
          previousWholePeriod: formatMoney(c.previousFull),
          changePercent: pct(c.change),
          biggestChanges: c.movers.slice(0, 5).map((m) => ({
            category: m.name,
            now: round(m.current),
            before: round(m.previous),
            change: round(m.delta),
          })),
        })),
        weeklyTrend: data.weeklyTrend.map((w) => ({ week: w.label, total: round(w.total), current: w.current })),
      };
    case "overspending":
      return {
        ...base,
        budgetsKeptPercent: pct(data.totals.hitRate),
        budgetedCutoffs: data.totals.budgetedCells,
        overCutoffs: data.totals.overCells,
        totalOverspend: round(data.totals.totalOverspend),
        spendingWithNoBudget: round(data.totals.unbudgetedSpend),
        categories: data.categories
          .filter((c) => c.cutoffsOver > 0 || c.current?.status === "over")
          .sort((a, b) => b.overRate - a.overRate || b.totalOverspend - a.totalOverspend)
          .slice(0, 10)
          .map((c) => ({
            category: c.name,
            overInCutoffs: `${c.cutoffsOver} of ${c.cutoffsBudgeted}`,
            totalOverspend: round(c.totalOverspend),
            worst: c.worstOver ? `${c.worstOver.label}: ${round(c.worstOver.amount)} over` : null,
            overStreak: c.streak,
            monthlyTarget: round(c.monthlyTarget),
            averagePerMonth: round(c.avgPerMonth),
            suggestedMonthlyTarget: c.suggestedTarget !== null ? round(c.suggestedTarget) : null,
            thisCutoff: c.current ? { spent: round(c.current.spent), target: round(c.current.target), status: c.current.status } : null,
          })),
      };
    case "category": {
      if (!args.categoryName) return { error: "Give categoryName for the category report." };
      const c = matchCategory(data.categories, args.categoryName);
      if (!c) return { error: `No single expense category matches "${args.categoryName}".`, categories: data.categories.map((x) => x.name) };
      return {
        ...base,
        category: c.name,
        monthlyTarget: round(c.monthlyTarget),
        totalSpent: round(c.totalSpent),
        averagePerMonth: round(c.avgPerMonth),
        overInCutoffs: `${c.cutoffsOver} of ${c.cutoffsBudgeted}`,
        nearLimitCutoffs: c.cutoffsNear,
        overStreak: c.streak,
        suggestedMonthlyTarget: c.suggestedTarget !== null ? round(c.suggestedTarget) : null,
        byCutoff: c.cells.map((cell, i) => ({
          cutoff: data.cutoffs[i]?.shortLabel ?? `#${i + 1}`,
          spent: round(cell.spent),
          target: round(cell.target),
          status: cell.status,
        })),
      };
    }
    case "cash_flow":
      return {
        ...base,
        totals: {
          income: round(data.totals.income),
          expense: round(data.totals.expense),
          netSaved: round(data.totals.netSaved),
          savingsRatePercent: pct(data.totals.savingsRate),
          averageMonthlyExpense: round(data.totals.avgMonthlyExpense),
          averageDailyExpense: round(data.totals.avgDailyExpense),
        },
        months: data.months.map((m) => ({
          month: m.label,
          complete: m.complete,
          income: round(m.income),
          salary: round(m.salary),
          expense: round(m.expense),
          netSaved: round(m.netSaved),
          leftOver: round(m.leftOver),
          savingsRatePercent: pct(m.savingsRate),
        })),
      };
    case "habits":
      return {
        ...base,
        byWeekday: data.weekdays.map((d) => ({ day: d.day, total: round(d.total), count: d.count })),
        frontLoading: data.frontLoading
          ? { shareSpentInFirst3DaysPercent: pct(data.frontLoading.share), cutoffs: data.frontLoading.cutoffs }
          : null,
        mostFrequent: data.frequent.slice(0, 8).map((f) => ({
          note: f.note,
          times: f.count,
          total: round(f.total),
          average: round(f.average),
          category: f.category,
        })),
        biggest: data.topExpenses.slice(0, 8).map((e) => ({ date: e.date.slice(0, 10), amount: round(e.amount), note: e.note, category: e.category })),
        weeklyTrend: data.weeklyTrend.map((w) => ({ week: w.label, total: round(w.total) })),
      };
    case "savings":
      return {
        ...base,
        funds: data.savings.map((f) => ({
          fund: f.name,
          deposits: round(f.deposits),
          withdrawals: round(f.withdrawals),
          timesWithdrawn: f.withdrawalCount,
          net: round(f.net),
          balance: round(f.balance),
          goal: round(f.goal),
        })),
      };
    case "loans":
      return {
        ...base,
        paymentsDue: data.loans.dueCount,
        paid: data.loans.paidCount,
        paidLate: data.loans.paidLateCount,
        dueTotal: round(data.loans.dueTotal),
        paidTotal: round(data.loans.paidTotal),
        overdue: data.loans.overdue.map((o) => ({ payee: o.payee, dueDate: o.dueDate.slice(0, 10), amount: round(o.amount) })),
      };
    case "insights":
    default:
      return {
        ...base,
        totals: {
          income: round(data.totals.income),
          expense: round(data.totals.expense),
          netSaved: round(data.totals.netSaved),
          savingsRatePercent: pct(data.totals.savingsRate),
          budgetsKeptPercent: pct(data.totals.hitRate),
          totalOverspend: round(data.totals.totalOverspend),
        },
        insights: data.insights.map((i) => ({ tone: i.tone, title: i.title, detail: i.detail })),
      };
  }
}

async function toolGetNetWorth() {
  const nw = await getNetWorth();
  return {
    netWorth: round(nw.netWorth),
    assets: round(nw.assets),
    debts: round(nw.debts),
    accounts: nw.accounts.map((a) => ({ account: a.name, balance: round(a.balance) })),
    loansOwed: nw.debtList.map((d) => ({ payee: d.payee, remaining: round(d.remaining), asOf: d.asOf })),
    trend: nw.months.slice(-6).map((m) => ({ month: m.label, assets: round(m.assets), debts: round(m.debts), netWorth: round(m.netWorth) })),
    debtsTrackedSince: nw.debtsTrackedSince,
  };
}

async function loanOverview() {
  const groups = await getLoanPaymentsByMonth();
  const today = manilaTodayISO();
  const firstHalf = Number(today.slice(8)) <= 15;
  return { payments: groups.flatMap((g) => g.payments), o: buildLoansOverview(groups.flatMap((g) => g.payments), today, firstHalf), today };
}

async function toolGetLoansOverview() {
  const { o } = await loanOverview();
  const brief = (p: { payee: string; dueDate: Date; amount: number }) => ({
    payee: p.payee,
    dueDate: dueKey(p.dueDate),
    amount: round(p.amount),
  });
  return {
    totalOwed: round(o.totalOwed),
    dueThisCutoffUnpaid: round(o.dueThisCutoff),
    overdueCount: o.overdueCount,
    nextPayment: o.nextPayment ? brief(o.nextPayment) : null,
    groups: o.buckets.map((b) => ({ group: b.title, payments: b.payments.map(brief) })),
    loans: o.loans.map((l) => ({
      payee: l.payee,
      remaining: l.remaining !== null ? round(l.remaining) : null,
      remainingAsOf: l.asOf,
      monthlyPayment: round(l.monthly),
      paidOffPercent: l.paidPct,
      estimatedPayoff: l.payoffLabel?.replace("≈ ", "") ?? null,
      nextDue: l.nextDue ? brief(l.nextDue) : null,
      isPlainBill: l.remaining === null,
    })),
  };
}

function matchPayee(payees: string[], name: string): string | undefined {
  return matchAccount(payees.map((p) => ({ name: p })), name)?.name;
}

async function toolAddLoanPayment(args: {
  payee: string;
  dueDate: string;
  amount?: number;
  remainingBalance?: number;
  accountName?: string;
  categoryName?: string;
  person?: "JENNA" | "KENNETH" | "SHARED";
  note?: string;
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.dueDate ?? "")) return { error: "dueDate must be YYYY-MM-DD." };
  const allPayees = [...new Set((await prisma.loanPayment.findMany({ select: { payee: true } })).map((p) => p.payee))];
  const payee = matchPayee(allPayees, args.payee) ?? args.payee.trim();
  const latest = await prisma.loanPayment.findFirst({ where: { payee }, orderBy: { dueDate: "desc" } });

  const accounts = await prisma.account.findMany({ where: { archived: false } });
  const account = args.accountName ? matchAccount(accounts, args.accountName) : accounts.find((a) => a.id === latest?.accountId);
  if (!account) {
    return {
      needsAccount: true,
      availableAccounts: accounts.map((a) => a.name),
      instruction: "Ask which account this will be paid from, then call add_loan_payment again with accountName.",
    };
  }

  let categoryId = latest?.categoryId ?? "";
  if (args.categoryName) {
    const categories = await prisma.category.findMany({ where: { archived: false, kind: "EXPENSE" } });
    const category = matchCategory(categories, args.categoryName);
    if (!category) return { error: `No single expense category matches "${args.categoryName}".`, availableCategories: categories.map((c) => c.name) };
    categoryId = category.id;
  }

  const amount = args.amount ?? (latest ? Number(latest.amount) : undefined);
  if (!amount || amount <= 0) return { needsAmount: true, instruction: "Ask how much is due, then call again with amount." };

  const form = new FormData();
  form.set("payee", payee);
  form.set("dueDate", args.dueDate);
  form.set("amount", String(amount));
  form.set("person", args.person ?? latest?.person ?? "SHARED");
  form.set("accountId", account.id);
  if (categoryId) form.set("categoryId", categoryId);
  const note = args.note ?? latest?.particulars;
  if (note) form.set("particulars", note);
  if (args.remainingBalance !== undefined) form.set("remainingBalance", String(args.remainingBalance));

  const result = await createLoanPayment(form);
  if (result.error) return { error: result.error };
  return {
    success: true,
    added: { payee, dueDate: args.dueDate, amount, account: account.name, remainingBalance: args.remainingBalance ?? null },
    copiedFromLatest: latest ? dueKey(latest.dueDate) : null,
    undoHint: "Can be undone from Settings > Recent Actions.",
  };
}

async function toolMarkLoanPaid(args: { payee: string; dueDate?: string }) {
  const unpaid = await prisma.loanPayment.findMany({ where: { paid: false }, orderBy: { dueDate: "asc" }, include: { account: true } });
  const payee = matchPayee([...new Set(unpaid.map((p) => p.payee))], args.payee);
  if (!payee) {
    return { error: `No unpaid payment matches "${args.payee}".`, unpaidPayees: [...new Set(unpaid.map((p) => p.payee))] };
  }
  const options = unpaid.filter((p) => p.payee === payee);
  const target = args.dueDate ? options.find((p) => dueKey(p.dueDate) === args.dueDate) : options[0];
  if (!target) {
    return {
      error: `No unpaid ${payee} payment due ${args.dueDate}.`,
      unpaid: options.map((p) => ({ dueDate: dueKey(p.dueDate), amount: Number(p.amount) })),
    };
  }
  const result = await toggleLoanPaymentPaid(target.id);
  if (result && "error" in result && result.error) return { error: result.error };
  return {
    success: true,
    paid: { payee, dueDate: dueKey(target.dueDate), amount: Number(target.amount), account: target.account.name },
    note: `An expense of ${formatMoney(Number(target.amount))} was logged from ${target.account.name} today. Unmark it on the Loans page to undo.`,
    otherUnpaid: options.filter((p) => p.id !== target.id).map((p) => ({ dueDate: dueKey(p.dueDate), amount: Number(p.amount) })),
  };
}

async function toolCheckAccountBalance(args: { accountName: string; realBalance: number; adjust?: boolean }) {
  const accounts = await prisma.account.findMany({ where: { archived: false } });
  const account = matchAccount(accounts, args.accountName);
  if (!account) return { needsAccount: true, availableAccounts: accounts.map((a) => a.name) };
  const result = await checkAccountBalance(account.id, Number(args.realBalance), args.adjust === true);
  switch (result.status) {
    case "match":
      return { account: account.name, result: "matches", balance: result.appBalance };
    case "mismatch":
      return {
        account: account.name,
        result: "different",
        appBalance: result.appBalance,
        realBalance: args.realBalance,
        difference: result.difference,
        instruction:
          "Tell the user the difference. Suggest looking for a missing or wrong entry first (find_transactions). Only if they want, call again with adjust true to add a Balance adjustment.",
      };
    case "adjusted":
      return {
        account: account.name,
        result: "adjusted",
        previousAppBalance: result.appBalance,
        adjustment: result.difference,
        undoHint: "Can be undone from Settings > Recent Actions.",
      };
    default:
      return { error: result.message };
  }
}

async function toolCanWeAfford(args: { amount: number; categoryName?: string; what?: string }) {
  const amount = Number(args.amount);
  if (!(amount > 0)) return { error: "Amount must be a positive number." };
  const cutoff = await getCurrentCutoff();
  const [accounts, categories, { o }] = await Promise.all([
    getAccountsWithBalances(),
    getExpenseCategoriesWithProgress(cutoff, cutoff.scope),
    loanOverview(),
  ]);
  const { extraMoney, spendingBalance, categoryRemaining } = computeExtraMoney(accounts, categories);
  const { daysLeft } = periodProgress(cutoff);

  const category = args.categoryName ? matchCategory(categories, args.categoryName) : undefined;
  const categoryLeft = category && category.periodTarget > 0 ? Math.max(0, category.periodTarget - category.periodTotal) : null;

  const billsDue = o.dueThisCutoff;
  const afterBills = extraMoney - billsDue;

  let verdict: "yes" | "yes, from its budget" | "tight" | "no";
  let reason: string;
  if (categoryLeft !== null && amount <= categoryLeft) {
    verdict = "yes, from its budget";
    reason = `${category!.name} still has ${formatMoney(categoryLeft)} left this cutoff, so it fits without touching extra money.`;
  } else {
    const fromExtra = categoryLeft !== null ? amount - categoryLeft : amount;
    if (fromExtra <= afterBills) {
      verdict = "yes";
      reason = `It fits in extra money even after the bills still due this cutoff (${formatMoney(afterBills)} left after bills).`;
    } else if (fromExtra <= extraMoney) {
      verdict = "tight";
      reason = `It fits in extra money (${formatMoney(extraMoney)}), but not once the ${formatMoney(billsDue)} of unpaid bills due this cutoff are counted.`;
    } else {
      verdict = "no";
      reason = `It's more than the extra money available (${formatMoney(extraMoney)}).`;
    }
  }

  return {
    item: args.what ?? null,
    amount,
    verdict,
    reason,
    extraMoney: round(extraMoney),
    spendingBalance: round(spendingBalance),
    setAsideForBudgets: round(categoryRemaining),
    unpaidBillsDueThisCutoff: round(billsDue),
    extraAfterBills: round(afterBills),
    category: category ? { name: category.name, leftThisCutoff: categoryLeft !== null ? round(categoryLeft) : null } : null,
    daysLeftInCutoff: daysLeft,
    extraPerDayAfterPurchase: daysLeft > 0 ? round((extraMoney - amount) / daysLeft) : null,
  };
}

/** "Jollibee Shaw 2pcs" and "jollibee shaw" group together. */
function noteKey(note: string | null): string {
  return (note ?? "")
    .toLowerCase()
    .replace(/[0-9]+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .slice(0, 3)
    .join(" ");
}

async function toolGetUncategorized(args: { days?: number }) {
  const days = Math.min(Math.max(Number(args.days) || 90, 7), 730);
  const since = new Date(`${dayjs(manilaTodayISO()).subtract(days, "day").format("YYYY-MM-DD")}T00:00:00Z`);
  const [rows, history, hints, categories] = await Promise.all([
    prisma.transaction.findMany({
      where: { entryType: "EXPENSE", categoryId: null, isAdjustment: false, date: { gte: since } },
      orderBy: { date: "desc" },
      include: { account: true },
    }),
    prisma.transaction.findMany({
      where: { entryType: "EXPENSE", categoryId: { not: null }, isAdjustment: false },
      select: { particulars: true, category: { select: { name: true, archived: true } } },
      orderBy: { date: "desc" },
      take: 3000,
    }),
    prisma.categoryHint.findMany({ include: { category: true } }),
    prisma.category.findMany({ where: { kind: "EXPENSE", archived: false }, select: { name: true } }),
  ]);

  // How notes like this were categorized before.
  const seen = new Map<string, Map<string, number>>();
  for (const h of history) {
    if (!h.category || h.category.archived) continue;
    const k = noteKey(h.particulars);
    if (!k) continue;
    const counts = seen.get(k) ?? new Map<string, number>();
    counts.set(h.category.name, (counts.get(h.category.name) ?? 0) + 1);
    seen.set(k, counts);
  }

  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = noteKey(r.particulars) || "(no note)";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }

  const out = [...groups.entries()]
    .map(([key, list]) => {
      const note = list[0].particulars ?? "(no note)";
      const lower = note.toLowerCase();
      const hint = hints.find((h) => lower.includes(h.keyword) && !h.category.archived && h.category.kind === "EXPENSE");
      const past = seen.get(key);
      const pastBest = past ? [...past.entries()].sort((a, b) => b[1] - a[1])[0] : undefined;
      return {
        note,
        count: list.length,
        total: round(list.reduce((s, r) => s + Number(r.amount), 0)),
        latest: dueKey(list[0].date),
        ids: list.slice(0, 40).map((r) => r.id),
        suggestedCategory: hint?.category.name ?? pastBest?.[0] ?? null,
        suggestionReason: hint
          ? `learned keyword "${hint.keyword}"`
          : pastBest
            ? `${pastBest[1]} similar ${pastBest[1] === 1 ? "expense was" : "expenses were"} put there before`
            : null,
        key,
      };
    })
    .sort((a, b) => b.total - a.total);

  return {
    days,
    uncategorizedCount: rows.length,
    uncategorizedTotal: round(rows.reduce((s, r) => s + Number(r.amount), 0)),
    groups: out.slice(0, 15).map((g) => ({ ...g, key: undefined })),
    moreGroups: Math.max(0, out.length - 15),
    availableCategories: categories.map((c) => c.name),
    instruction:
      "Show the groups as a short numbered list with the suggested category (or ask for ones with no suggestion). After the user confirms, call categorize_transactions once per category with the ids.",
  };
}

async function toolCategorizeTransactions(args: { ids: string[]; categoryName: string; learnKeyword?: string }) {
  const ids = Array.isArray(args.ids) ? args.ids.filter((x) => typeof x === "string").slice(0, 200) : [];
  if (ids.length === 0) return { error: "No ids given." };
  const categories = await prisma.category.findMany({ where: { archived: false, kind: "EXPENSE" } });
  const category = matchCategory(categories, args.categoryName);
  if (!category) return { error: `No single expense category matches "${args.categoryName}".`, availableCategories: categories.map((c) => c.name) };

  const rows = await prisma.transaction.findMany({
    where: { id: { in: ids }, entryType: "EXPENSE" },
    include: { account: true, category: true },
  });
  let changed = 0;
  let total = 0;
  for (const row of rows) {
    if (row.categoryId === category.id) continue;
    const updated = await prisma.transaction.update({
      where: { id: row.id },
      data: { categoryId: category.id },
      include: { account: true, category: true },
    });
    await recordActivity({
      entity: "TRANSACTION",
      action: "UPDATE",
      entityId: row.id,
      summary: `Bes AI put ${formatMoney(Number(row.amount))} "${row.particulars ?? "expense"}" under ${category.name}`,
      before: transactionSnapshot(row),
      after: transactionSnapshot(updated),
    });
    changed++;
    total += Number(row.amount);
  }

  if (args.learnKeyword?.trim()) {
    const keyword = args.learnKeyword.trim().toLowerCase();
    await prisma.categoryHint.upsert({
      where: { keyword },
      update: { categoryId: category.id },
      create: { keyword, categoryId: category.id },
    });
  }

  return {
    success: true,
    category: category.name,
    updated: changed,
    total: round(total),
    skipped: ids.length - changed,
    learnedKeyword: args.learnKeyword?.trim().toLowerCase() ?? null,
    undoHint: "Each change can be undone from Settings > Recent Actions.",
  };
}

async function toolGetDailyBrief() {
  const brief = await getDailyBrief();
  return { day: brief.day, facts: brief.context };
}

export async function executeMoreTool(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "get_report":
      return toolGetReport(args as Parameters<typeof toolGetReport>[0]);
    case "get_net_worth":
      return toolGetNetWorth();
    case "get_loans_overview":
      return toolGetLoansOverview();
    case "add_loan_payment":
      return toolAddLoanPayment(args as Parameters<typeof toolAddLoanPayment>[0]);
    case "mark_loan_paid":
      return toolMarkLoanPaid(args as Parameters<typeof toolMarkLoanPaid>[0]);
    case "check_account_balance":
      return toolCheckAccountBalance(args as Parameters<typeof toolCheckAccountBalance>[0]);
    case "can_we_afford":
      return toolCanWeAfford(args as Parameters<typeof toolCanWeAfford>[0]);
    case "get_uncategorized":
      return toolGetUncategorized(args as Parameters<typeof toolGetUncategorized>[0]);
    case "categorize_transactions":
      return toolCategorizeTransactions(args as Parameters<typeof toolCategorizeTransactions>[0]);
    case "get_daily_brief":
      return toolGetDailyBrief();
    case "manage_memory":
      return manageMemory(args as Parameters<typeof manageMemory>[0]);
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
