import Link from "next/link";
import dayjs from "dayjs";
import { getAllTransactions, getCalendarMonth } from "@/lib/queries";
import { manilaTodayISO } from "@/lib/dates";
import { MaskableAmount } from "@/components/MaskableAmount";
import { DeletableTransactionRow } from "@/components/DeletableTransactionRow";
import { MarkPaidButton } from "@/components/MarkPaidButton";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Spending tint for a day cell: one hue, darker = more spent that day
 * (relative to the month's biggest day). */
function tint(spent: number, max: number): string | undefined {
  if (spent <= 0 || max <= 0) return undefined;
  const r = spent / max;
  const alpha = r > 0.66 ? 0.55 : r > 0.33 ? 0.36 : r > 0.12 ? 0.22 : 0.12;
  return `rgba(234, 88, 12, ${alpha})`;
}

export async function CalendarView({ month, day }: { month?: string; day?: string }) {
  const today = manilaTodayISO();
  const monthKey = month && /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
  const first = dayjs(`${monthKey}-01`);
  const selected =
    day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day.startsWith(monthKey)
      ? day
      : today.startsWith(monthKey)
      ? today
      : null;

  const [data, allTransactions] = await Promise.all([
    getCalendarMonth(monthKey),
    selected ? getAllTransactions() : Promise.resolve([]),
  ]);
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const maxSpent = Math.max(0, ...data.days.map((d) => d.spent));

  const cells: (string | null)[] = Array(first.day()).fill(null);
  for (let i = 1; i <= first.daysInMonth(); i++) cells.push(first.date(i).format("YYYY-MM-DD"));
  while (cells.length % 7) cells.push(null);

  const href = (m: string, d?: string) => `/transactions?view=calendar&month=${m}${d ? `&day=${d}` : ""}`;
  const prev = first.subtract(1, "month").format("YYYY-MM");
  const next = first.add(1, "month").format("YYYY-MM");

  const selectedDay = selected ? byDate.get(selected) : undefined;
  const dayTransactions = selected
    ? allTransactions.filter((tx) => new Date(tx.date).toISOString().slice(0, 10) === selected)
    : [];
  const dayBills = selected ? data.bills.filter((b) => new Date(b.dueDate).toISOString().slice(0, 10) === selected) : [];

  const busiest = data.days.reduce<(typeof data.days)[number] | null>((m, d) => (d.spent > (m?.spent ?? 0) ? d : m), null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Link href={href(prev)} scroll={false} aria-label="Previous month" className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-lg text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
          ‹
        </Link>
        <h2 className="text-base font-bold tracking-tight">{first.format("MMMM YYYY")}</h2>
        <Link href={href(next)} scroll={false} aria-label="Next month" className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-lg text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
          ›
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Spent" value={<MaskableAmount value={data.spent} />} />
        <Stat label="Income" value={<MaskableAmount value={data.income} />} tone="text-emerald-700 dark:text-emerald-400" />
        <Stat
          label="Biggest day"
          value={busiest ? <>{dayjs(busiest.date).format("MMM D")}</> : "—"}
          sub={busiest ? <MaskableAmount value={busiest.spent} compact /> : undefined}
        />
      </div>

      <div className="rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="grid grid-cols-7 pb-1">
          {WEEKDAYS.map((w) => (
            <span key={w} className="text-center text-[0.625rem] font-semibold uppercase tracking-wide text-zinc-400">
              {w}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((date, i) => {
            if (!date) return <span key={`e${i}`} />;
            const d = byDate.get(date);
            const isToday = date === today;
            const isSelected = date === selected;
            const label = [
              dayjs(date).format("MMMM D"),
              d?.spent ? `spent ${Math.round(d.spent)} pesos` : "nothing spent",
              d?.income ? `income ${Math.round(d.income)} pesos` : "",
              d?.billsUnpaid ? `${d.billsUnpaid} bill due` : "",
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <Link
                key={date}
                href={href(monthKey, date)}
                scroll={false}
                aria-label={label}
                aria-current={isSelected ? "date" : undefined}
                className={`relative flex min-h-[3.4rem] flex-col justify-between rounded-lg p-1 transition active:scale-95 ${
                  isSelected ? "ring-2 ring-zinc-900 dark:ring-zinc-100" : isToday ? "ring-1 ring-emerald-600" : ""
                }`}
                style={{ backgroundColor: tint(d?.spent ?? 0, maxSpent) }}
              >
                <span className="flex items-start justify-between">
                  <span className={`text-[0.6875rem] font-semibold ${isToday ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
                    {Number(date.slice(8))}
                  </span>
                  <span className="flex gap-0.5 pt-0.5">
                    {(d?.income ?? 0) > 0 && <i className="h-1.5 w-1.5 rounded-full bg-emerald-600" />}
                    {(d?.billsUnpaid ?? 0) > 0 && <i className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                    {(d?.billsDue ?? 0) > 0 && d?.billsUnpaid === 0 && <i className="h-1.5 w-1.5 rounded-full bg-zinc-400" />}
                  </span>
                </span>
                {(d?.spent ?? 0) > 0 && (
                  <MaskableAmount value={d!.spent} compact className="truncate text-[0.625rem] font-semibold tabular-nums leading-tight" />
                )}
              </Link>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-2 text-[0.625rem] font-medium text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-1">
            <i className="h-2.5 w-4 rounded-sm" style={{ background: "linear-gradient(90deg, rgba(234,88,12,0.12), rgba(234,88,12,0.55))" }} />
            Darker = spent more
          </span>
          <span className="flex items-center gap-1">
            <i className="h-1.5 w-1.5 rounded-full bg-emerald-600" /> Income
          </span>
          <span className="flex items-center gap-1">
            <i className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Bill due
          </span>
          <span className="flex items-center gap-1">
            <i className="h-1.5 w-1.5 rounded-full bg-zinc-400" /> Bill paid
          </span>
        </div>
      </div>

      {selected && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between px-1">
            <h3 className="text-sm font-semibold">{dayjs(selected).format("dddd, MMM D")}</h3>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {selectedDay?.spent ? (
                <>
                  Spent <MaskableAmount value={selectedDay.spent} className="font-semibold text-zinc-900 dark:text-zinc-100" />
                </>
              ) : (
                "Nothing spent"
              )}
            </span>
          </div>

          {dayBills.length > 0 && (
            <ul className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              {dayBills.map((b) => (
                <li key={b.id} className="flex items-center gap-3 border-b border-zinc-100 px-3.5 py-2.5 last:border-b-0 dark:border-zinc-800">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${b.paid ? "bg-zinc-400" : "bg-amber-500"}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.payee}</p>
                    <p className="text-[0.6875rem] text-zinc-500 dark:text-zinc-400">{b.paid ? "Bill paid" : "Bill due"}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <MaskableAmount value={b.amount} className="text-sm font-semibold" />
                    {!b.paid && <MarkPaidButton id={b.id} />}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {dayTransactions.length > 0 ? (
            <div className="flex flex-col gap-1 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              {dayTransactions.map((tx) => (
                <DeletableTransactionRow key={tx.id} transaction={tx} />
              ))}
            </div>
          ) : (
            dayBills.length === 0 && (
              <p className="rounded-2xl border border-dashed border-zinc-300 p-5 text-center text-sm text-zinc-400 dark:border-zinc-700">
                Nothing logged this day.
              </p>
            )
          )}
        </section>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone = "",
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white px-3 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-[0.6875rem] font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className={`truncate text-sm font-bold tabular-nums ${tone}`}>
        {value}
        {sub && <span className="ml-1 text-[0.6875rem] font-semibold text-zinc-500 dark:text-zinc-400">{sub}</span>}
      </p>
    </div>
  );
}
