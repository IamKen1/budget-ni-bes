import { prisma } from "@/lib/prisma";
import { getChain, isModelGone, recordTokenLimit, replaceDeadModel, type ChainEntry, type Purpose } from "@/lib/ai/models";

export class AiProviderError extends Error {
  status: number;
  key: string;
  body: string;
  constructor(key: string, status: number, body: string) {
    super(`${key} API error ${status}: ${body.slice(0, 500)}`);
    this.status = status;
    this.key = key;
    this.body = body;
  }
}

/** No model left to try: every one is rate-limited, out of credit or down. */
export class AiUnavailableError extends Error {
  /** When the soonest blocked model is expected back, if known. */
  retryAt: Date | null;
  constructor(retryAt: Date | null) {
    super("No AI model available right now.");
    this.retryAt = retryAt;
  }
}

const CALL_TIMEOUT_MS = 45_000;

type ApiMessage = { role: string; content?: unknown; tool_calls?: unknown; tool_call_id?: string };

/** Gemini's function calling needs a thought_signature on every function-call
 * part, which only Gemini itself produces; tool calls made earlier in the turn by
 * another model (before it hit a limit) never have one, and Gemini rejects the
 * whole request (400 "Function call is missing a thought_signature"). So for
 * Gemini, earlier tool-call round trips are turned into plain text. */
export function flattenToolHistory(messages: unknown[]): unknown[] {
  const out: ApiMessage[] = [];
  for (const raw of messages as ApiMessage[]) {
    if (raw.role === "assistant" && raw.tool_calls) {
      out.push({ role: "assistant", content: raw.content || "(previously called a tool this turn)" });
    } else if (raw.role === "tool") {
      // Its own "user" turn, so the history never ends on a model turn, which
      // Gemini also rejects.
      out.push({ role: "user", content: `(tool result: ${raw.content})` });
    } else {
      out.push(raw);
    }
  }
  return out;
}

/** Rough token count of a request: about 4 characters a token for this
 * English/Taglish/JSON mix, rounded up to stay on the safe side. */
function estimateTokens(body: Record<string, unknown>): number {
  return Math.ceil(JSON.stringify(body).length / 3.8);
}

/** "Request too large … Limit 8000, Requested 10884" (Groq 413, or a 429 where
 * a single request is over the per-minute cap). */
function tooLargeLimit(status: number, body: string): number | null {
  const m = body.match(/Limit (\d+), Requested (\d+)/i);
  if (status === 413) return m ? Number(m[1]) : 0;
  if (status === 429 && m && Number(m[2]) > Number(m[1])) return Number(m[1]);
  return null;
}

async function callEntry(entry: ChainEntry, body: Record<string, unknown>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(entry.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${entry.apiKey}` },
      body: JSON.stringify({ ...body, model: entry.model }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AiProviderError(entry.key, timedOut ? 504 : 0, timedOut ? "timed out" : String(err));
  }
  if (!res.ok) throw new AiProviderError(entry.key, res.status, await res.text());
  return res.json();
}

/** How long to stop using a model after this error, or null to not block it.
 * Groq's text gives the real wait ("try again in 1h15m51.5s"); daily quotas
 * reset in about a day; anything else gets a short pause. */
function blockMs(key: string, status: number, body: string): number | null {
  if (status === 402) return 24 * 60 * 60 * 1000; // out of credit
  if (status === 401 || status === 403) return 60 * 60 * 1000; // bad key or no access
  if (status === 503 || status === 504) return 2 * 60 * 1000; // overloaded or too slow
  if (status !== 429) return null;
  if (key.startsWith("groq")) {
    const m = body.match(/try again in\s*(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
    if (m) {
      const ms = ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000;
      if (ms > 0) return ms;
    }
  }
  if (/per\s*day|PerDay/i.test(body)) return 24 * 60 * 60 * 1000;
  return 2 * 60 * 1000;
}

/** Models currently paused, by chain key. Past entries are cleared as it goes. */
export async function getBlocked(): Promise<Map<string, Date>> {
  const now = new Date();
  await prisma.aiProviderStatus.deleteMany({ where: { retryAfter: { lte: now } } });
  const rows = await prisma.aiProviderStatus.findMany();
  return new Map(rows.map((r) => [r.provider, r.retryAfter]));
}

async function block(key: string, ms: number, blocked: Map<string, Date>) {
  const retryAfter = new Date(Date.now() + ms);
  blocked.set(key, retryAfter);
  await prisma.aiProviderStatus.upsert({
    where: { provider: key },
    update: { retryAfter },
    create: { provider: key, retryAfter },
  });
}

/** One conversation turn's walk through the models. Sticks with the model that
 * last answered, so a tool loop doesn't retry models that already failed. */
export type ChainRun = {
  chain: ChainEntry[];
  position: number;
  blocked: Map<string, Date>;
  /** Providers already re-discovered this turn (at most once each). */
  replaced: Set<string>;
};

export async function startRun(purpose: Purpose): Promise<ChainRun> {
  const [chain, blocked] = await Promise.all([getChain(purpose), getBlocked()]);
  return { chain, position: 0, blocked, replaced: new Set() };
}

/** Calls the first available model. `body` may depend on the model (Gemini
 * needs flattened tool history). Returns the parsed JSON and which model answered. */
export async function callChain(
  run: ChainRun,
  body: (entry: ChainEntry) => Record<string, unknown>
): Promise<{ json: unknown; entry: ChainEntry }> {
  let lastErr: unknown = null;
  let skippedForSize = false;
  for (let i = run.position; i < run.chain.length; i++) {
    const entry = run.chain[i];
    if (run.blocked.has(entry.key)) continue;
    const payload = body(entry);
    if (entry.flattenToolHistory && Array.isArray(payload.messages)) {
      payload.messages = flattenToolHistory(payload.messages);
    }
    if (entry.maxTokens && estimateTokens(payload) > entry.maxTokens) {
      skippedForSize = true;
      continue;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const json = await callEntry(entry, payload);
        run.position = i;
        return { json, entry };
      } catch (err) {
        lastErr = err;
        if (!(err instanceof AiProviderError)) break;
        console.error(`Bes AI: ${entry.key} failed (${err.status}):`, err.body.slice(0, 300));

        const limit = tooLargeLimit(err.status, err.body);
        if (limit !== null) {
          // Too big for this model, not a quota problem: skip it, and remember
          // the cap so it's skipped up front next time.
          skippedForSize = true;
          if (limit > 0) await recordTokenLimit(entry, limit).catch(() => {});
          break;
        }

        if (isModelGone(err.status, err.body)) {
          if (!run.replaced.has(entry.provider)) {
            run.replaced.add(entry.provider);
            const fresh = await replaceDeadModel(entry).catch(() => []);
            run.chain = [
              ...run.chain.slice(0, i),
              ...fresh,
              ...run.chain.slice(i).filter((e) => e.provider !== entry.provider),
            ];
            i--; // try what's now at this position
          }
          break;
        }

        const ms = blockMs(entry.key, err.status, err.body);
        if (ms !== null) {
          await block(entry.key, ms, run.blocked);
          break;
        }
        // Other errors (500, a bad request this model choked on): one retry,
        // then the next model.
      }
    }
  }
  const unavailable = run.chain.length === 0 || run.chain.every((e) => run.blocked.has(e.key));
  if (unavailable || lastErr === null || (skippedForSize && lastErr instanceof AiProviderError && tooLargeLimit(lastErr.status, lastErr.body) !== null)) {
    const times = run.chain.map((e) => run.blocked.get(e.key)?.getTime()).filter((t): t is number => !!t);
    throw new AiUnavailableError(times.length ? new Date(Math.min(...times)) : null);
  }
  throw lastErr;
}

/** A single prompt, no tools: for short jobs like the brief or a receipt. */
export async function quickCompletion(
  purpose: Purpose,
  messages: unknown[],
  extra: Record<string, unknown> = {}
): Promise<{ text: string; model: string }> {
  const run = await startRun(purpose);
  const { json, entry } = await callChain(run, () => ({ messages, temperature: 0.3, ...extra }));
  const text = (json as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "";
  return { text: stripThinking(text), model: entry.key };
}

/** Some models (Qwen 3 and similar) put their reasoning in <think> tags. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();
}

/** Speech to text with Groq Whisper; the model is found the same automatic way. */
export async function transcribe(audio: Blob, filename: string): Promise<string> {
  const run = await startRun("stt");
  let lastErr: unknown = new AiUnavailableError(null);
  for (let i = 0; i < run.chain.length; i++) {
    const entry = run.chain[i];
    if (run.blocked.has(entry.key)) continue;
    const form = new FormData();
    form.append("file", audio, filename);
    form.append("model", entry.model);
    form.append("response_format", "json");
    // Names and words it would otherwise mishear.
    form.append("prompt", "Taglish budget notes: gastos, sahod, ipon, Maribank, BPI, GCash, Cash on Hand, grocery, piso, pesos.");
    try {
      const res = await fetch(entry.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${entry.apiKey}` },
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
      const body = await res.text();
      if (res.ok) return (JSON.parse(body).text ?? "").trim();
      lastErr = new AiProviderError(entry.key, res.status, body);
      if (isModelGone(res.status, body) && !run.replaced.has(entry.provider)) {
        run.replaced.add(entry.provider);
        const fresh = await replaceDeadModel(entry).catch(() => []);
        run.chain = [...run.chain.slice(0, i), ...fresh, ...run.chain.slice(i + 1).filter((e) => e.provider !== entry.provider)];
        i--;
        continue;
      }
      const ms = blockMs(entry.key, res.status, body);
      if (ms !== null) await block(entry.key, ms, run.blocked);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
