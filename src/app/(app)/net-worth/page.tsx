import Link from "next/link";
import dayjs from "dayjs";
import { getNetWorth } from "@/lib/queries";
import { accountColor } from "@/lib/account-colors";
import { accountTypeLabel } from "@/lib/labels";
import { MaskableAmount } from "@/components/MaskableAmount";

export default async function NetWorthPage() {
  const { assets, debts, netWorth, accounts, debtList, months, debtsTrackedSince } = await getNetWorth();

  const prev = months.length >= 2 ? months[months.length - 2] : null;
  const change = prev ? netWorth - prev.netWorth : null;

  // Bars share one baseline at 0 so a negative month reads as going below it.
  const values = months.map((m) => m.netWorth);
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const span = hi - lo || 1;
  const zeroPct = (hi / span) * 100;

  const card = "rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900";

  return (
    <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <header className="flex items-center justify-between pt-2">
        <div>
          <Link href="/accounts" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
            ‹ Accounts
          </Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">Net worth</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Everything you have, minus everything you owe</p>
        </div>
      </header>

      <section className="rounded-[22px] bg-zinc-900 p-4 text-white shadow-sm dark:border dark:border-zinc-800">
        <p className="text-xs font-medium text-white/60">Net worth today</p>
        <p className={`mt-0.5 text-4xl font-bold tracking-tight tabular-nums ${netWorth < 0 ? "text-red-400" : ""}`}>
          <MaskableAmount value={netWorth} />
        </p>
        {change !== null && prev && (
          <p
            className={`mt-1.5 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
              change >= 0 ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"
            }`}
          >
            {change >= 0 ? "▲ +" : "▼ −"}
            <MaskableAmount value={Math.abs(change)} /> since end of {dayjs(`${prev.monthKey}-01`).format("MMMM")}
          </p>
        )}
        <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-white/10 pt-3">
          <div>
            <p className="text-[0.6875rem] font-medium text-white/60">You have</p>
            <MaskableAmount value={assets} className="text-base font-semibold tabular-nums text-emerald-300" />
          </div>
          <span className="text-lg text-white/40" aria-hidden>
            −
          </span>
          <div className="text-right">
            <p className="text-[0.6875rem] font-medium text-white/60">You owe</p>
            <MaskableAmount value={debts} className="text-base font-semibold tabular-nums text-red-300" />
          </div>
        </div>
      </section>

      {months.length > 1 && (
        <section>
          <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Net worth by month</h2>
          <div className={`${card} p-4`}>
            <div className="relative flex h-40 items-stretch gap-1.5" role="img" aria-label="Net worth at the end of each month; the table below has the numbers">
              <span className="absolute inset-x-0 border-t border-zinc-200 dark:border-zinc-700" style={{ top: `${zeroPct}%` }} />
              {months.map((m, i) => {
                const last = i === months.length - 1;
                const h = (Math.abs(m.netWorth) / span) * 100;
                const top = m.netWorth >= 0 ? zeroPct - h : zeroPct;
                return (
                  <div key={m.monthKey} className="group relative flex-1" title={`${m.label}: ${Math.round(m.netWorth).toLocaleString("en-PH")} pesos`}>
                    <span
                      className={`absolute inset-x-0 transition ${
                        m.netWorth < 0
                          ? "rounded-b-[4px] bg-red-500"
                          : last
                          ? "rounded-t-[4px] bg-emerald-600"
                          : "rounded-t-[4px] bg-emerald-600/45 group-hover:bg-emerald-600/70"
                      }`}
                      style={{ top: `${top}%`, height: `${Math.max(h, 1)}%` }}
                    />
                    {last && (
                      <MaskableAmount
                        value={m.netWorth}
                        compact
                        className="absolute inset-x-0 -translate-y-full whitespace-nowrap pb-1 text-center text-[0.625rem] font-bold tabular-nums"
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex gap-1.5">
              {months.map((m, i) => (
                <span
                  key={m.monthKey}
                  className={`flex-1 text-center text-[0.625rem] font-semibold ${
                    i === months.length - 1 ? "text-zinc-900 dark:text-zinc-100" : "text-zinc-400"
                  }`}
                >
                  {i === months.length - 1 ? "Now" : dayjs(`${m.monthKey}-01`).format("MMM")}
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      <section>
        <div className="flex items-baseline justify-between px-1 pb-2">
          <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">What you have</h2>
          <MaskableAmount value={assets} className="text-xs font-semibold text-zinc-500 dark:text-zinc-400" />
        </div>
        <ul className={`${card} overflow-hidden`}>
          {accounts.map((a, i) => (
            <li key={a.id} className="border-b border-zinc-100 last:border-b-0 dark:border-zinc-800">
              <Link href={`/accounts/${a.id}`} className="flex items-center gap-3 px-4 py-3">
                <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-zinc-300 dark:ring-white/25" style={{ backgroundColor: accountColor(i) }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.name}</span>
                  <span className="block text-[0.6875rem] text-zinc-400">{accountTypeLabel[a.type]}</span>
                </span>
                <MaskableAmount value={a.balance} className={`text-sm font-semibold tabular-nums ${a.balance < 0 ? "text-red-600 dark:text-red-400" : ""}`} />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="flex items-baseline justify-between px-1 pb-2">
          <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">What you owe</h2>
          <Link href="/loans" className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Loans ›
          </Link>
        </div>
        {debtList.length > 0 ? (
          <ul className={`${card} overflow-hidden`}>
            {debtList.map((d) => (
              <li key={d.payee} className="flex items-center gap-3 border-b border-zinc-100 px-4 py-3 last:border-b-0 dark:border-zinc-800">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.payee}</span>
                  <span className="block text-[0.6875rem] text-zinc-400">Balance as of {dayjs(d.asOf).format("MMM D")}</span>
                </span>
                <MaskableAmount value={d.remaining} className="text-sm font-semibold tabular-nums text-red-600 dark:text-red-400" />
              </li>
            ))}
          </ul>
        ) : (
          <p className={`${card} p-4 text-sm text-zinc-500 dark:text-zinc-400`}>No loan balances entered.</p>
        )}
        <p className="px-1 pt-2 text-[0.6875rem] leading-relaxed text-zinc-400">
          Uses the latest &ldquo;remaining balance&rdquo; entered on each loan payment, up to today. Loans with no remaining
          balance entered aren&rsquo;t counted. Update it on the Loans page when you pay.
        </p>
      </section>

      {months.length > 0 && (
        <section>
          <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Month by month</h2>
          <div className={`${card} overflow-hidden`}>
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-zinc-50 text-[0.6875rem] text-zinc-500 dark:bg-zinc-800/60 dark:text-zinc-400">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Month end</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Have</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Owe</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Net worth</th>
                </tr>
              </thead>
              <tbody>
                {months
                  .slice()
                  .reverse()
                  .map((m, i) => (
                    <tr key={m.monthKey} className="border-t border-zinc-100 dark:border-zinc-800">
                      <th scope="row" className="px-3 py-2 font-medium">
                        {i === 0 ? "Now" : m.label}
                      </th>
                      <td className="px-2 py-2 text-right">
                        <MaskableAmount value={m.assets} compact />
                      </td>
                      <td className="px-2 py-2 text-right text-red-600 dark:text-red-400">
                        <MaskableAmount value={m.debts} compact />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">
                        <MaskableAmount value={m.netWorth} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {debtsTrackedSince && (
            <p className="px-1 pt-2 text-[0.6875rem] text-zinc-400">
              Starts {dayjs(`${debtsTrackedSince}-01`).format("MMMM YYYY")}, when loan balances were first entered.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
