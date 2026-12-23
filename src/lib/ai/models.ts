import { after } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Which AI models Bes AI uses — found automatically, never hard-coded.
 *
 * Free model line-ups change all the time (Groq dropped Llama 3.3, HF backends
 * drop models, Gemini renames). Each provider here lists its own models, ranks
 * them, and test-calls the best few with a real tool-call request. The ones that
 * work are saved in AiModelChoice and used until:
 *  - a few days pass: the list is refreshed in the background after a reply, or
 *  - a call says the model is gone (404/410/"model not found"): a new one is
 *    found right away and the same reply carries on with it.
 */

export type Purpose = "chat" | "vision" | "stt";

type Listed = { id: string; context?: number };

type ProviderDef = {
  id: string;
  purpose: Purpose;
  /** Requests go here: chat completions, or audio transcriptions for stt. */
  url: string;
  apiKey: string | undefined;
  /** How many working models to keep; each is its own step in the chain, and on
   * Groq and Gemini each model has its own rate limit. */
  slots: number;
  /** Used only when the model list can't be fetched and nothing is saved yet. */
  fallback: string[];
  list: (key: string) => Promise<Listed[]>;
  /** Candidate models, best first. */
  rank: (models: Listed[]) => string[];
  /** Gemini rejects tool-call history it didn't write; chat.ts flattens it. */
  flattenToolHistory?: boolean;
};

export type ChainEntry = {
  /** provider:model — rate limits are tracked per model. */
  key: string;
  provider: string;
  model: string;
  url: string;
  apiKey: string;
  flattenToolHistory: boolean;
  /** Biggest request (tokens) this model takes, when the provider caps it. */
  maxTokens?: number;
};

const REFRESH_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** A provider is never re-discovered more often than this, so a broken provider
 * can't make every message spend time testing models. */
const MIN_REDISCOVER_MS = 10 * 60 * 1000;
const PROBE_TIMEOUT_MS = 20_000;

/** Parameter count from a model id, e.g. "gpt-oss-120b" -> 120. */
function sizeOf(id: string): number {
  const m = id.match(/(\d+(?:\.\d+)?)b(?![a-z])/i);
  return m ? Number(m[1]) : 0;
}

/** Version number from a model id, e.g. "gemini-3.5-flash-lite" -> 3.5. */
function versionOf(id: string): number {
  const m = id.match(/-(\d+(?:\.\d+)?)(?:-|$)/);
  return m ? Number(m[1]) : 0;
}

/** Sorts by the first matching preference, then newest version, then biggest. */
function byPreference(ids: string[], prefs: RegExp[]): string[] {
  const score = (id: string) => {
    const i = prefs.findIndex((r) => r.test(id));
    return i === -1 ? prefs.length : i;
  };
  return [...ids].sort((a, b) => score(a) - score(b) || versionOf(b) - versionOf(a) || sizeOf(b) - sizeOf(a));
}

async function getJson(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

const GROQ_EXCLUDE = /whisper|guard|safeguard|orpheus|tts|allam|compound|playai|embed|distil|saba|arabic/i;

const groqList = async (key: string): Promise<Listed[]> => {
  const j = await getJson("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${key}` });
  return (j.data ?? [])
    .filter((m: { active?: boolean }) => m.active !== false)
    .map((m: { id: string; context_window?: number }) => ({ id: m.id, context: m.context_window }));
};

const geminiList = async (key: string): Promise<Listed[]> => {
  const j = await getJson(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${key}`);
  return (j.models ?? [])
    .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m: { name: string; inputTokenLimit?: number }) => ({ id: m.name.replace(/^models\//, ""), context: m.inputTokenLimit }));
};

// Lite first: in testing the full flash models were the ones timing out or
// answering 503 "high demand", while flash-lite answered tool calls in ~1.5s.
const GEMINI_PREFS = [
  /^gemini-[\d.]+-flash-lite$/,
  /^gemini-flash-lite-latest$/,
  /^gemini-[\d.]+-flash$/,
  /^gemini-flash-latest$/,
  /flash-lite/,
];
const GEMINI_EXCLUDE = /tts|image|live|audio|embed|omni|exp|robotics|computer|banana|thinking|8b/i;

type OpenRouterModel = {
  id: string;
  context_length?: number;
  supported_parameters?: string[];
  architecture?: { input_modalities?: string[] };
};

const openRouterModels = async (): Promise<OpenRouterModel[]> =>
  (await getJson("https://openrouter.ai/api/v1/models")).data ?? [];

const OPENROUTER_SMALL = /1\.7b|nano|mini|lfm|toolcall|flint|^~/i;

function defs(): ProviderDef[] {
  return [
    {
      id: "groq",
      purpose: "chat",
      url: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: process.env.GROQ_API_KEY,
      slots: 3,
      fallback: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
      list: groqList,
      rank: (models) =>
        byPreference(
          models.filter((m) => !GROQ_EXCLUDE.test(m.id) && (m.context ?? 32_000) >= 32_000).map((m) => m.id),
          [/gpt-oss-120b/, /kimi-k/, /qwen3/, /llama-4-maverick/, /llama-4/, /gpt-oss-20b/, /llama-3\.3-70b/]
        ),
    },
    {
      id: "gemini",
      purpose: "chat",
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      apiKey: process.env.AI_STUDIO_KEY,
      slots: 2,
      fallback: ["gemini-flash-lite-latest", "gemini-flash-latest"],
      list: geminiList,
      rank: (models) =>
        byPreference(
          models.map((m) => m.id).filter((id) => /flash/.test(id) && !GEMINI_EXCLUDE.test(id) && !/preview/.test(id)),
          GEMINI_PREFS
        ),
      flattenToolHistory: true,
    },
    {
      id: "openrouter",
      purpose: "chat",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_KEY,
      slots: 2,
      fallback: [],
      list: async () =>
        (await openRouterModels())
          .filter(
            (m) =>
              m.id.endsWith(":free") &&
              m.supported_parameters?.includes("tools") &&
              (m.context_length ?? 0) >= 32_000 &&
              !OPENROUTER_SMALL.test(m.id)
          )
          .map((m) => ({ id: m.id, context: m.context_length })),
      rank: (models) =>
        byPreference(
          models.map((m) => m.id),
          [/glm-5/, /glm/, /nemotron-3-ultra/, /nemotron-3\.5-super/, /gemma-4-31b/, /qwen3/, /gpt-oss-120b/, /gemma/]
        ),
    },
    {
      id: "huggingface",
      purpose: "chat",
      url: "https://router.huggingface.co/v1/chat/completions",
      apiKey: process.env.HF_TOKEN,
      slots: 1,
      fallback: ["openai/gpt-oss-120b"],
      list: async (key) => {
        const j = await getJson("https://router.huggingface.co/v1/models", { Authorization: `Bearer ${key}` });
        return (j.data ?? [])
          .filter((m: { providers?: { status?: string; supports_tools?: boolean }[] }) =>
            m.providers?.some((p) => p.supports_tools && p.status === "live")
          )
          .map((m: { id: string }) => ({ id: m.id }));
      },
      // HF lists close to a hundred models; only known tool-calling families are
      // worth testing.
      rank: (models) => {
        const prefs = [/gpt-oss-120b/, /Qwen3\.\d+-27B$/, /GLM-5\.\d+-Flash$/, /DeepSeek-V4[.\d]*-Flash$/, /Llama-3\.3-70B/];
        return byPreference(
          models.map((m) => m.id).filter((id) => prefs.some((r) => r.test(id))),
          prefs
        );
      },
    },
    {
      id: "openrouter-vision",
      purpose: "vision",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: process.env.OPENROUTER_KEY,
      slots: 2,
      fallback: [],
      list: async () =>
        (await openRouterModels())
          .filter((m) => m.id.endsWith(":free") && m.architecture?.input_modalities?.includes("image"))
          .map((m) => ({ id: m.id })),
      rank: (models) =>
        byPreference(
          models.map((m) => m.id),
          [/gemma-4-31b/, /nemotron.*vl/, /qwen.*vl/i, /gemma/, /llama-4/]
        ),
    },
    {
      id: "groq-stt",
      purpose: "stt",
      url: "https://api.groq.com/openai/v1/audio/transcriptions",
      apiKey: process.env.GROQ_API_KEY,
      slots: 2,
      fallback: ["whisper-large-v3-turbo", "whisper-large-v3"],
      list: groqList,
      rank: (models) => byPreference(models.map((m) => m.id).filter((id) => /whisper/i.test(id)), [/turbo/, /large-v3/]),
    },
  ];
}

// ---------------------------------------------------------------------------
// Testing a model
// ---------------------------------------------------------------------------

/** 1×1 red PNG, enough to check a model accepts images. */
const PROBE_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const PROBE_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_balances",
      description: "Get the current balance of every account.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
];

/**
 * - "ok": answered properly (a tool call for chat, any answer for vision).
 * - "busy": the model exists but is rate-limited, out of credit or overloaded
 *   right now; kept as a backup.
 * - "bad": the model is gone, or it doesn't call tools.
 */
type ProbeResult = "ok" | "busy" | "bad";

async function probe(def: ProviderDef, model: string): Promise<{ result: ProbeResult; limit?: number }> {
  if (def.purpose === "stt") return { result: "ok" };
  const body =
    def.purpose === "vision"
      ? {
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: "What color is this image? Answer in one word." },
                { type: "image_url", image_url: { url: PROBE_IMAGE } },
              ],
            },
          ],
        }
      : {
          model,
          messages: [
            { role: "system", content: "You are a budget assistant. Always use tools to get real numbers." },
            { role: "user", content: "How much money do we have in total?" },
          ],
          tools: PROBE_TOOLS,
          tool_choice: "auto",
        };
  try {
    const res = await fetch(def.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${def.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    // Groq reports its per-minute token cap; a request bigger than that is
    // refused outright (413), so the chain skips this model for big requests.
    const limit = Number(res.headers.get("x-ratelimit-limit-tokens")) || undefined;
    if (res.status === 429 || res.status === 402 || res.status >= 500) return { result: "busy", limit };
    if (!res.ok) return { result: "bad" };
    const json = await res.json();
    const message = json.choices?.[0]?.message;
    if (def.purpose === "vision") return { result: message?.content ? "ok" : "bad", limit };
    return { result: message?.tool_calls?.length ? "ok" : "bad", limit };
  } catch {
    // Timed out: it exists but is too slow right now.
    return { result: "busy" };
  }
}

// ---------------------------------------------------------------------------
// Discovery and the saved choice
// ---------------------------------------------------------------------------

type Limits = Record<string, number>;
type Choice = { models: string[]; limits: Limits; checkedAt: Date };

function asLimits(value: unknown): Limits {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Limits) : {};
}

async function discover(def: ProviderDef, exclude: string[] = []): Promise<{ models: string[]; limits: Limits }> {
  const key = def.apiKey!;
  let candidates: string[];
  try {
    candidates = def.rank(await def.list(key)).filter((m) => !exclude.includes(m));
  } catch (err) {
    console.error(`Bes AI: couldn't list ${def.id} models:`, err);
    return { models: [], limits: {} };
  }
  if (def.purpose === "stt") return { models: candidates.slice(0, def.slots), limits: {} };

  const tested = candidates.slice(0, Math.max(def.slots * 2, 5));
  const results = await Promise.all(tested.map((m) => probe(def, m)));
  const ok = tested.filter((_, i) => results[i].result === "ok");
  const busy = tested.filter((_, i) => results[i].result === "busy");
  const limits: Limits = {};
  tested.forEach((m, i) => {
    if (results[i].limit) limits[m] = results[i].limit!;
  });
  console.log(
    `Bes AI: ${def.id} models tested:`,
    tested.map((m, i) => `${m}=${results[i].result}${results[i].limit ? `(${results[i].limit} tok/min)` : ""}`).join(", ")
  );
  return { models: [...ok, ...busy].slice(0, def.slots), limits };
}

async function saveChoice(def: ProviderDef, models: string[], limits: Limits) {
  const checkedAt = new Date();
  const kept = Object.fromEntries(Object.entries(limits).filter(([m]) => models.includes(m)));
  await prisma.aiModelChoice.upsert({
    where: { provider: def.id },
    update: { models, limits: kept, checkedAt },
    create: { provider: def.id, models, limits: kept, checkedAt },
  });
  return kept;
}

/** Finds working models again and saves them. Keeps the old list when nothing
 * new could be found, unless the old list is exactly what failed. */
async function rediscover(def: ProviderDef, previous: Choice | undefined, exclude: string[] = []): Promise<Choice> {
  const found = await discover(def, exclude);
  const kept = (previous?.models ?? []).filter((m) => !exclude.includes(m));
  const models =
    found.models.length > 0 ? found.models : kept.length > 0 ? kept : def.fallback.filter((m) => !exclude.includes(m));
  const limits = await saveChoice(def, models, { ...previous?.limits, ...found.limits });
  return { models, limits, checkedAt: new Date() };
}

function entries(def: ProviderDef, choice: Pick<Choice, "models" | "limits">): ChainEntry[] {
  return choice.models.map((model) => ({
    key: `${def.id}:${model}`,
    provider: def.id,
    model,
    url: def.url,
    apiKey: def.apiKey!,
    flattenToolHistory: def.flattenToolHistory ?? false,
    maxTokens: choice.limits[model],
  }));
}

/** The models to try, in order. Providers with nothing saved are discovered now;
 * providers whose list is old are refreshed after the response is sent. */
export async function getChain(purpose: Purpose): Promise<ChainEntry[]> {
  // Vision also uses Gemini's chat models: the flash-lite ones read images.
  const wanted = defs().filter((d) => d.apiKey && (d.purpose === purpose || (purpose === "vision" && d.id === "gemini")));
  if (wanted.length === 0) return [];

  const rows = await prisma.aiModelChoice.findMany({ where: { provider: { in: wanted.map((d) => d.id) } } });
  const saved = new Map<string, Choice>(
    rows.map((r) => [r.provider, { models: r.models, limits: asLimits(r.limits), checkedAt: r.checkedAt }])
  );

  const now = Date.now();
  const stale: ProviderDef[] = [];
  const lists = await Promise.all(
    wanted.map(async (def): Promise<Pick<Choice, "models" | "limits">> => {
      const choice = saved.get(def.id);
      if (!choice || choice.models.length === 0) {
        if (choice && now - choice.checkedAt.getTime() < MIN_REDISCOVER_MS) return { models: [], limits: {} };
        return rediscover(def, choice);
      }
      if (now - choice.checkedAt.getTime() > REFRESH_AFTER_MS) stale.push(def);
      return choice;
    })
  );

  if (stale.length > 0) {
    after(async () => {
      for (const def of stale) await rediscover(def, saved.get(def.id)).catch(() => {});
    });
  }

  return wanted.flatMap((def, i) => entries(def, lists[i]));
}

/** A call said this model doesn't exist anymore. Finds replacements for its
 * provider right away and returns them, so the same reply can carry on. */
export async function replaceDeadModel(entry: ChainEntry): Promise<ChainEntry[]> {
  const def = defs().find((d) => d.id === entry.provider);
  if (!def) return [];
  const row = await prisma.aiModelChoice.findUnique({ where: { provider: def.id } });
  const previous: Choice | undefined = row
    ? { models: row.models, limits: asLimits(row.limits), checkedAt: row.checkedAt }
    : undefined;
  if (previous && Date.now() - previous.checkedAt.getTime() < MIN_REDISCOVER_MS) {
    // Just looked: drop the dead one from the saved list without testing again.
    const models = previous.models.filter((m) => m !== entry.model);
    return entries(def, { models, limits: await saveChoice(def, models, previous.limits) });
  }
  console.warn(`Bes AI: ${entry.key} is gone, looking for a replacement`);
  return entries(def, await rediscover(def, previous, [entry.model]));
}

/** A model refused a request as too big for it; remember its limit so bigger
 * requests skip it from now on. */
export async function recordTokenLimit(entry: ChainEntry, limit: number) {
  const row = await prisma.aiModelChoice.findUnique({ where: { provider: entry.provider } });
  if (!row) return;
  const limits = { ...asLimits(row.limits), [entry.model]: limit };
  await prisma.aiModelChoice.update({ where: { provider: entry.provider }, data: { limits } });
}

/** True when an error means the model itself no longer exists or isn't served,
 * as opposed to a rate limit or an outage. */
export function isModelGone(status: number, body: string): boolean {
  if (status === 404 || status === 410) return true;
  if (status !== 400 && status !== 422) return false;
  return /model_not_found|model_not_supported|decommission|does not exist|not found|no longer (?:supported|available)|invalid model|unknown model|not a valid model|unsupported model/i.test(
    body
  );
}

/** For the health check page/script: what each provider is using right now. */
export async function describeModels() {
  const rows = await prisma.aiModelChoice.findMany();
  return rows.map((r) => ({
    provider: r.provider,
    models: r.models,
    limits: asLimits(r.limits),
    checkedAt: r.checkedAt.toISOString(),
  }));
}

/** Looks up every provider's models again right now (Settings > Bes AI models). */
export async function rediscoverAll() {
  const rows = await prisma.aiModelChoice.findMany();
  const saved = new Map(rows.map((r) => [r.provider, { models: r.models, limits: asLimits(r.limits), checkedAt: r.checkedAt }]));
  await Promise.all(defs().filter((d) => d.apiKey).map((d) => rediscover(d, saved.get(d.id))));
  // A fresh look: clear the pauses so every model gets a new try.
  await prisma.aiProviderStatus.deleteMany({});
}
