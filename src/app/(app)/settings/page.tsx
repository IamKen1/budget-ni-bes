import Link from "next/link";
import { getRecentActivity } from "@/lib/actions/activity";
import { ActivityRow } from "@/components/ActivityRow";
import { ClearDataForm } from "@/components/ClearDataForm";
import { ScanSheetButton } from "@/components/ScanSheetButton";
import { logout } from "@/lib/actions/session";
import { AdvanceCutoffForm } from "@/components/AdvanceCutoffForm";
import { describeCutoff, getCurrentCutoff, getCutoffAdvances, nextCutoffBoundary } from "@/lib/queries";
import dayjs from "dayjs";
import { describeModels } from "@/lib/ai/models";
import { prisma } from "@/lib/prisma";
import { AiModelsCard, type AiModelRow } from "@/components/AiModelsCard";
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

const AI_PROVIDERS: Record<string, { label: string; purpose: string }> = {
  groq: { label: "Groq", purpose: "chat" },
  gemini: { label: "Google Gemini", purpose: "chat, receipts" },
  openrouter: { label: "OpenRouter", purpose: "chat backup" },
  huggingface: { label: "Hugging Face", purpose: "chat backup" },
  "openrouter-vision": { label: "OpenRouter", purpose: "receipts backup" },
  "groq-stt": { label: "Groq Whisper", purpose: "voice" },
};

async function getAiModelRows(): Promise<AiModelRow[]> {
  const [models, paused] = await Promise.all([
    describeModels(),
    prisma.aiProviderStatus.findMany({ where: { retryAfter: { gt: new Date() } } }),
  ]);
  const order = Object.keys(AI_PROVIDERS);
  return models
    .sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider))
    .map((m) => {
      const caps = Object.values(m.limits);
      const small = caps.length > 0 && Math.max(...caps) < 12_000;
      return {
        provider: m.provider,
        label: AI_PROVIDERS[m.provider]?.label ?? m.provider,
        purpose: AI_PROVIDERS[m.provider]?.purpose ?? "",
        models: m.models,
        checked: dayjs(m.checkedAt).format("MMM D, h:mm A"),
        note: small
          ? `Free tier takes up to ${Math.round(Math.max(...caps) / 1000)}k tokens a request: too small for a chat, used for the daily brief`
          : null,
        paused: paused.filter((p) => p.provider.startsWith(`${m.provider}:`)).length,
      };
    });
}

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

  return (
    <div className="flex flex-col gap-5 pb-4 lg:mx-auto lg:max-w-lg lg:px-4 lg:pt-6">
      <header className="pt-2">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          App preferences and safety tools
        </p>
      </header>

      <section id="cutoff" className="scroll-mt-4">
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Cutoff
        </h2>
        <p className="px-1 pb-2 text-xs text-zinc-400">
          Current: <span className="font-medium text-zinc-600 dark:text-zinc-300">{cutoff.label.replace("-", "–")}</span>{" "}
          · {dayjs(cutoff.start).format("MMM D")} to {dayjs(cutoff.end).format("MMM D")}
          {cutoff.advanced && " (started early)"}
        </p>
        <AdvanceCutoffForm
          nextCutoffLabel={nextCutoff.label}
          advances={advances.map((a) => ({
            id: a.id,
            label: a.label,
            boundary: a.boundary.toISOString(),
            startsOn: a.startsOn.toISOString(),
          }))}
        />
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Recent Actions
        </h2>
        <p className="px-1 pb-2 text-xs text-zinc-400">
          Made a mistake — wrong amount, wrong category, deleted the wrong entry? Undo it here.
        </p>
        <div className="flex flex-col gap-1 rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          {activity.items.map((a) => (
            <ActivityRow key={a.id} id={a.id} summary={a.summary} when={a.when} undone={a.undone} />
          ))}
          {activity.items.length === 0 && (
            <p className="p-3 text-sm text-zinc-400">No recent actions yet.</p>
          )}
        </div>
        {activity.totalPages > 1 && (
          <div className="mt-2 flex items-center justify-center gap-4">
            <Link
              href={`/settings?page=${activity.page - 1}`}
              aria-disabled={activity.page <= 1}
              className={`text-sm font-medium ${
                activity.page <= 1
                  ? "pointer-events-none text-zinc-300 dark:text-zinc-700"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              Previous
            </Link>
            <span className="text-xs text-zinc-400">
              Page {activity.page} of {activity.totalPages}
            </span>
            <Link
              href={`/settings?page=${activity.page + 1}`}
              aria-disabled={activity.page >= activity.totalPages}
              className={`text-sm font-medium ${
                activity.page >= activity.totalPages
                  ? "pointer-events-none text-zinc-300 dark:text-zinc-700"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              Next
            </Link>
          </div>
        )}
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Bes AI models
        </h2>
        <p className="px-1 pb-2 text-xs text-zinc-400">
          Bes AI finds working free models by itself and switches when one stops working. Nothing to set by hand.
        </p>
        <AiModelsCard rows={aiModelRows} />
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Phones
        </h2>
        <p className="px-1 pb-2 text-xs text-zinc-400">
          Phones paired with the Android app. Remove one you lost or replaced.
        </p>
        <DevicesCard
          rows={devices.map((d) => ({
            id: d.id,
            name: d.name,
            paired: MANILA_DAY.format(d.createdAt),
            lastSeen: d.lastSeenAt ? MANILA_TIME.format(d.lastSeenAt) : null,
          }))}
        />
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Resync from Sheet
        </h2>
        <p className="px-1 pb-2 text-xs text-zinc-400">
          Check your JenKen Family.xlsx against what’s logged here — shows what’s different, doesn’t change anything automatically.
        </p>
        <ScanSheetButton />
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Export
        </h2>
        <a
          href="/api/export"
          className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm transition active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div>
            <p className="text-sm font-medium">Download as Excel</p>
            <p className="text-xs text-zinc-400">All transactions, accounts, budget, and savings funds — .xlsx</p>
          </div>
          <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 flex-shrink-0 text-zinc-400">
            <path
              d="M12 4v12m0 0-4-4m4 4 4-4M5 20h14"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Account
        </h2>
        <form action={logout}>
          <button
            type="submit"
            className="flex w-full items-center justify-between rounded-2xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900"
          >
            <span className="text-sm font-medium">Log out</span>
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 flex-shrink-0 text-zinc-400">
              <path
                d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </form>
      </section>

      <section>
        <h2 className="px-1 pb-2 text-sm font-semibold text-zinc-500 dark:text-zinc-400">
          Danger Zone
        </h2>
        <ClearDataForm />
      </section>
    </div>
  );
}
