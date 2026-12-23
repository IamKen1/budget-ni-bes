import Link from "next/link";
import { getRecentActivity } from "@/lib/actions/activity";
import { ActivityRow } from "@/components/ActivityRow";
import { ClearDataForm } from "@/components/ClearDataForm";
import { ScanSheetButton } from "@/components/ScanSheetButton";
import { logout } from "@/lib/actions/session";
import { AdvanceCutoffForm } from "@/components/AdvanceCutoffForm";
import { describeCutoff, getCurrentCutoff, getCutoffAdvances, nextCutoffBoundary } from "@/lib/queries";
import dayjs from "dayjs";
import { getAiModelRows } from "@/lib/ai/model-rows";
import { prisma } from "@/lib/prisma";
import { AiModelsCard } from "@/components/AiModelsCard";
import { DevicesCard } from "@/components/DevicesCard";

// The server runs in UTC; show times as the family sees them.
const MANILA_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });
const MANILA_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const CARD =
  "overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900";

function SectionHeader({ title, note, aside }: { title: string; note?: string; aside?: React.ReactNode }) {
  return (
    <div className="px-1 pb-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-zinc-500 dark:text-zinc-400">{title}</h2>
        {aside}
      </div>
      {note && <p className="mt-0.5 text-xs text-zinc-400 dark:text-zinc-500">{note}</p>}
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-[1.125rem] w-[1.125rem]" aria-hidden>
      <path d={d} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconTile({ d, tone = "zinc" }: { d: string; tone?: "zinc" | "emerald" }) {
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
        tone === "emerald"
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
          : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
      }`}
    >
      <Icon d={d} />
    </span>
  );
}

const ICON = {
  phone: "M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5ZM11 18.5h2",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
  sheet: "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13ZM4 10h16M4 15h16M10 10v10",
  logout: "M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9",
  chevron: "m9 6 6 6-6 6",
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const aiModelRows = await getAiModelRows();
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const [activity, cutoff, advances, devices] = await Promise.all([
    getRecentActivity(page, 5),
    getCurrentCutoff(),
    getCutoffAdvances(),
    prisma.device.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "asc" } }),
  ]);
  const nextCutoff = describeCutoff(nextCutoffBoundary(cutoff.boundary));

  const pagerLink = (disabled: boolean) =>
    `rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
      disabled
        ? "pointer-events-none text-zinc-300 dark:text-zinc-700"
        : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
    }`;

  return (
    <div className="flex flex-col gap-7 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <header className="pt-1">
        <h1 className="text-[1.3125rem] font-extrabold tracking-tight">Settings</h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">Cutoffs, phones, your data and safety tools</p>
      </header>

      {/* ---- Android app + paired phones ---- */}
      <section>
        <SectionHeader title="Android app" />
        <a
          href="/download/android"
          download="budget-ni-bes.apk"
          className="flex items-center gap-3 rounded-2xl bg-emerald-700 p-4 text-white shadow-sm transition active:scale-[0.99] dark:bg-emerald-800"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Icon d={ICON.phone} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Download the Android app</span>
            <span className="mt-0.5 block text-[0.6875rem] leading-snug text-emerald-100">
              Open this on the phone, install the APK, then pair with the passcode.
            </span>
          </span>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-emerald-800">
            <Icon d={ICON.download} />
          </span>
        </a>

        <div className="mt-3">
          <p className="px-1 pb-1.5 text-[0.6875rem] font-medium text-zinc-400 dark:text-zinc-500">
            Paired phones · remove one you lost or replaced
          </p>
          <DevicesCard
            rows={devices.map((d) => ({
              id: d.id,
              name: d.name,
              paired: MANILA_DAY.format(d.createdAt),
              lastSeen: d.lastSeenAt ? MANILA_TIME.format(d.lastSeenAt) : null,
            }))}
          />
        </div>
      </section>

      {/* ---- Cutoff ---- */}
      <section id="cutoff" className="scroll-mt-4">
        <SectionHeader title="Cutoff" />
        <AdvanceCutoffForm
          nextCutoffLabel={nextCutoff.label}
          current={{
            label: cutoff.label.replace("-", "–"),
            range: `${dayjs(cutoff.start).format("MMM D")} to ${dayjs(cutoff.end).format("MMM D")}`,
            advanced: cutoff.advanced,
          }}
          advances={advances.map((a) => ({
            id: a.id,
            label: a.label,
            boundary: a.boundary.toISOString(),
            startsOn: a.startsOn.toISOString(),
          }))}
        />
      </section>

      {/* ---- Recent actions ---- */}
      <section>
        <SectionHeader
          title="Recent actions"
          note="Wrong amount, wrong category, deleted the wrong entry? Undo it here."
        />
        <div className={CARD}>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {activity.items.map((a) => (
              <ActivityRow key={a.id} id={a.id} summary={a.summary} when={a.when} undone={a.undone} />
            ))}
          </div>
          {activity.items.length === 0 && <p className="p-4 text-sm text-zinc-400">No recent actions yet.</p>}
          {activity.totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-3 py-2 dark:border-zinc-800">
              <Link
                href={`/settings?page=${activity.page - 1}`}
                aria-disabled={activity.page <= 1}
                className={pagerLink(activity.page <= 1)}
              >
                Previous
              </Link>
              <span className="text-[0.6875rem] text-zinc-400">
                Page {activity.page} of {activity.totalPages}
              </span>
              <Link
                href={`/settings?page=${activity.page + 1}`}
                aria-disabled={activity.page >= activity.totalPages}
                className={pagerLink(activity.page >= activity.totalPages)}
              >
                Next
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* ---- Data ---- */}
      <section>
        <SectionHeader title="Your data" />
        <div className="flex flex-col gap-2">
          <a
            href="/api/export"
            className={`${CARD} flex items-center gap-3 px-4 py-3 transition active:scale-[0.99]`}
          >
            <IconTile d={ICON.download} tone="emerald" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Download as Excel</span>
              <span className="block text-[0.6875rem] text-zinc-400">
                Transactions, accounts, budget and savings funds (.xlsx)
              </span>
            </span>
            <span className="shrink-0 text-zinc-300 dark:text-zinc-600">
              <Icon d={ICON.chevron} />
            </span>
          </a>
          <ScanSheetButton />
        </div>
      </section>

      {/* ---- Bes AI ---- */}
      <section>
        <SectionHeader
          title="Bes AI models"
          note="Bes AI finds working free models by itself and switches when one stops working. Nothing to set by hand."
        />
        <AiModelsCard rows={aiModelRows} />
      </section>

      {/* ---- Account ---- */}
      <section>
        <SectionHeader title="Account" />
        <form action={logout}>
          <button
            type="submit"
            className={`${CARD} flex w-full items-center gap-3 px-4 py-3 text-left transition active:scale-[0.99]`}
          >
            <IconTile d={ICON.logout} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Log out</span>
              <span className="block text-[0.6875rem] text-zinc-400">Sign out of this browser</span>
            </span>
            <span className="shrink-0 text-zinc-300 dark:text-zinc-600">
              <Icon d={ICON.chevron} />
            </span>
          </button>
        </form>
      </section>

      {/* ---- Danger zone ---- */}
      <section className="mt-2 border-t border-dashed border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="px-1 pb-2 text-sm font-semibold text-red-600 dark:text-red-400">Danger zone</h2>
        <ClearDataForm />
      </section>
    </div>
  );
}
