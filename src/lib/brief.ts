import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/format";
import { manilaTodayISO } from "@/lib/dates";
import { periodProgress } from "@/lib/category-status";
import {
  getAccountsWithBalances,
  getCurrentCutoff,
  getExpenseCategoriesWithProgress,
  getLoanPaymentsByMonth,
  computeExtraMoney,
} from "@/lib/queries";
import { quickCompletion } from "@/lib/ai/client";

export type BriefTone = "good" | "warn" | "bad" | "info";

export type BriefFact = {
  tone: BriefTone;
  text: string;
  /** Opens Bes AI with this message already sent. */
  ask?: { label: string; prompt: string };
  href?: string;
};

export type DailyBrief = {
  day: string;
  facts: BriefFact[];
  /** Everything above plus bills and budgets, as plain lines for the AI. */
  context: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");
const utc = (key: string) => new Date(`${key}T00:00:00Z`);

async function spentBetween(fromKey: string, toKey: string) {
  const r = await prisma.transaction.aggregate({
    where: { entryType: "EXPENSE", isAdjustment: false, date: { gte: utc(fromKey), lte: utc(toKey) } },
    _sum: { amount: true },
    _count: true,
  });
  return { total: Number(r._sum.amount ?? 0), count: r._count };
}

/** Today's brief: plain facts worked out from the data, no AI needed. */
export async function getDailyBrief(): Promise<DailyBrief> {
  const todayKey = manilaTodayISO();
  const today = dayjs(todayKey);
  const cutoff = await getCurrentCutoff();

  // Week = Monday to today, against the same days of last week.
  const weekStart = today.subtract((today.day() + 6) % 7, "day");
  const daysIn = today.diff(weekStart, "day") + 1;
  const lastWeekStart = weekStart.subtract(7, "day");

  const [accounts, categories, loanGroups, yesterday, thisWeek, lastWeek, uncategorized] = await Promise.all([
    getAccountsWithBalances(),
    getExpenseCategoriesWithProgress(cutoff, cutoff.scope),
    getLoanPaymentsByMonth(),
    spentBetween(iso(today.subtract(1, "day")), iso(today.subtract(1, "day"))),
    spentBetween(iso(weekStart), todayKey),
    spentBetween(iso(lastWeekStart), iso(lastWeekStart.add(daysIn - 1, "day"))),
    prisma.transaction.count({
      where: {
        entryType: "EXPENSE",
        categoryId: null,
        isAdjustment: false,
        date: { gte: utc(iso(today.subtract(30, "day"))) },
      },
    }),
  ]);

  const { extraMoney, spendingBalance, categoryRemaining } = computeExtraMoney(accounts, categories);
  const { daysLeft, pace } = periodProgress(cutoff);

  const facts: BriefFact[] = [];
  const context: string[] = [`Today is ${today.format("dddd, MMMM D")}. Budget period: ${cutoff.label}, ${daysLeft} days left.`];

  // Yesterday
  if (yesterday.count > 0) {
    facts.push({
      tone: "info",
      text: `Yesterday: ${formatMoney(yesterday.total)} spent on ${yesterday.count} ${yesterday.count === 1 ? "expense" : "expenses"}.`,
    });
  } else {
    facts.push({ tone: "good", text: "No spending logged yesterday." });
  }
  context.push(`Spent yesterday: ${formatMoney(yesterday.total)} (${yesterday.count} expenses).`);

  // This week against last week
  if (lastWeek.total > 0 || thisWeek.total > 0) {
    const label = daysIn === 1 ? "today" : `the first ${daysIn} days`;
    if (lastWeek.total > 0) {
      const change = (thisWeek.total - lastWeek.total) / lastWeek.total;
      const pct = Math.abs(Math.round(change * 100));
      const more = change > 0;
      facts.push({
        tone: Math.abs(change) < 0.05 ? "info" : more ? (change > 0.25 ? "bad" : "warn") : "good",
        text:
          pct < 5
            ? `This week: ${formatMoney(thisWeek.total)}, about the same as last week by ${daysIn === 1 ? "this day" : "now"}.`
            : `This week: ${formatMoney(thisWeek.total)}, ${pct}% ${more ? "more" : "less"} than ${label} of last week.`,
      });
    } else {
      facts.push({ tone: "info", text: `This week so far: ${formatMoney(thisWeek.total)}.` });
    }
  }
  context.push(
    `This week so far (Mon–today, ${daysIn} days): ${formatMoney(thisWeek.total)}; same days last week: ${formatMoney(lastWeek.total)}.`
  );

  // Budgets: near the limit (over-budget ones are already on Home's Needs attention)
  const budgeted = categories.filter((c) => c.periodTarget > 0);
  const over = budgeted.filter((c) => c.periodTotal > c.periodTarget);
  const near = budgeted
    .filter((c) => c.periodTotal <= c.periodTarget && c.periodTotal / c.periodTarget >= 0.8)
    .sort((a, b) => b.periodTotal / b.periodTarget - a.periodTotal / a.periodTarget);
  if (near.length > 0) {
    const c = near[0];
    const left = c.periodTarget - c.periodTotal;
    facts.push({
      tone: "warn",
      text:
        near.length === 1
          ? `${c.name} has ${formatMoney(left)} left (${Math.round((c.periodTotal / c.periodTarget) * 100)}% used).`
          : `${c.name} and ${near.length - 1} more are at 80% or more of their budget.`,
      href: "/categories",
    });
  }
  for (const c of over) context.push(`Over budget: ${c.name}, ${formatMoney(c.periodTotal - c.periodTarget)} over.`);
  for (const c of near) context.push(`Near limit: ${c.name}, ${formatMoney(c.periodTarget - c.periodTotal)} left.`);
  context.push(`Share of the budget period passed: ${Math.round(pace * 100)}%.`);

  // Extra money per day
  const perDay = daysLeft > 0 ? extraMoney / daysLeft : 0;
  facts.push(
    extraMoney > 0
      ? {
          tone: "good",
          text: `Extra money: ${formatMoney(extraMoney)}, about ${formatMoney(Math.floor(perDay))} a day for ${daysLeft} ${daysLeft === 1 ? "day" : "days"}.`,
        }
      : {
          tone: "bad",
          text: `Extra money is ${formatMoney(extraMoney)}: the unspent budgets are more than what's left in the spending accounts.`,
        }
  );
  context.push(
    `Extra money: ${formatMoney(extraMoney)} (spending accounts ${formatMoney(spendingBalance)} minus ${formatMoney(categoryRemaining)} still set aside for budgets).`
  );

  // Bills (shown on Home already; for the AI line)
  const unpaid = loanGroups.flatMap((g) => g.payments).filter((p) => !p.paid);
  const dueKey = (d: Date) => new Date(d).toISOString().slice(0, 10);
  const soon = iso(today.add(3, "day"));
  const overdue = unpaid.filter((p) => dueKey(p.dueDate) < todayKey);
  const dueSoon = unpaid.filter((p) => dueKey(p.dueDate) >= todayKey && dueKey(p.dueDate) <= soon);
  for (const p of overdue) context.push(`Overdue bill: ${p.payee} ${formatMoney(p.amount)}, was due ${dueKey(p.dueDate)}.`);
  for (const p of dueSoon) context.push(`Bill due soon: ${p.payee} ${formatMoney(p.amount)} on ${dueKey(p.dueDate)}.`);
  if (overdue.length === 0 && dueSoon.length === 0) context.push("No bills due in the next 3 days.");

  // Cleanup and checks
  if (uncategorized > 0) {
    facts.push({
      tone: "warn",
      text: `${uncategorized} ${uncategorized === 1 ? "expense" : "expenses"} from the last 30 days ${uncategorized === 1 ? "has" : "have"} no category.`,
      ask: { label: "Sort them", prompt: "Help me sort my uncategorized expenses." },
    });
  }
  const staleCutoff = Date.now() - 30 * DAY_MS;
  const unchecked = accounts.filter(
    (a) => a.balance !== 0 && (!a.lastCheckedAt || new Date(a.lastCheckedAt).getTime() < staleCutoff)
  );
  if (unchecked.length > 0) {
    facts.push({
      tone: "info",
      text:
        unchecked.length === 1
          ? `${unchecked[0].name} hasn't been checked against the real balance in 30+ days.`
          : `${unchecked.length} accounts haven't been checked against their real balance in 30+ days.`,
      href: unchecked.length === 1 ? `/accounts/${unchecked[0].id}` : "/accounts",
    });
  }

  return { day: todayKey, facts, context };
}

const TIP_PROMPT = `You write the one-line daily money brief for a family's budget app. Given today's facts, write ONE or TWO short sentences (max 200 characters total) with the single most useful thing to know or do today. Be specific and use the numbers given. Plain English only, no Tagalog, no greetings, no emoji, no markdown, no quotes.`;

/** The AI-written line for today's brief, made once a day and saved. Null when
 * no model answers in time; the brief still shows its facts. */
export async function getBriefTip(brief: DailyBrief): Promise<string | null> {
  const saved = await prisma.dailyBrief.findUnique({ where: { day: brief.day } });
  if (saved) return saved.tip;

  try {
    const { text } = await Promise.race([
      quickCompletion("chat", [
        { role: "system", content: TIP_PROMPT },
        { role: "user", content: brief.context.join("\n") },
      ]),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("brief timed out")), 15_000)),
    ]);
    const tip = text.replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim().slice(0, 280);
    if (!tip) return null;
    await prisma.dailyBrief.upsert({ where: { day: brief.day }, update: { tip }, create: { day: brief.day, tip } });
    return tip;
  } catch (err) {
    console.error("Daily brief tip failed:", err);
    return null;
  }
}
