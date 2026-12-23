import dayjs from "dayjs";
import { describeModels } from "@/lib/ai/models";
import { prisma } from "@/lib/prisma";
import type { AiModelRow } from "@/components/AiModelsCard";

const AI_PROVIDERS: Record<string, { label: string; purpose: string }> = {
  groq: { label: "Groq", purpose: "chat" },
  gemini: { label: "Google Gemini", purpose: "chat, receipts" },
  openrouter: { label: "OpenRouter", purpose: "chat backup" },
  huggingface: { label: "Hugging Face", purpose: "chat backup" },
  "openrouter-vision": { label: "OpenRouter", purpose: "receipts backup" },
  "groq-stt": { label: "Groq Whisper", purpose: "voice" },
};

/** Settings > Bes AI models: the picked models per provider (web page and the phone's /api/bes/models). */
export async function getAiModelRows(): Promise<AiModelRow[]> {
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
        checkedAt: m.checkedAt,
        note: small
          ? `Free tier takes up to ${Math.round(Math.max(...caps) / 1000)}k tokens a request: too small for a chat, used for the daily brief`
          : null,
        paused: paused.filter((p) => p.provider.startsWith(`${m.provider}:`)).length,
      };
    });
}
