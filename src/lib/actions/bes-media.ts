"use server";

import { quickCompletion, transcribe, AiUnavailableError } from "@/lib/ai/client";
import { manilaTodayISO } from "@/lib/dates";

const MAX_IMAGE_CHARS = 3_500_000; // ~2.6 MB image as a data URL
const MAX_AUDIO_BYTES = 3_000_000;

const RECEIPT_PROMPT = `Read this receipt photo. Reply with JSON only, no other text:
{"readable": true|false, "merchant": string|null, "total": number|null, "date": "YYYY-MM-DD"|null, "items": [{"name": string, "amount": number}], "paidWith": string|null}
- total: the final amount paid (after discounts, including VAT), as a number without currency signs.
- date: the receipt's date; null if not printed. Today is TODAY.
- items: at most 8 main line items; [] if unreadable.
- paidWith: e.g. "Cash", "GCash", "Maya", a card name, if printed.
- If this isn't a receipt or can't be read, set readable false.`;

type Receipt = {
  readable?: boolean;
  merchant?: string | null;
  total?: number | null;
  date?: string | null;
  items?: { name?: string; amount?: number }[];
  paidWith?: string | null;
};

const peso = (n: number) => `₱${n.toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Reads a receipt photo with a vision model and returns a message for Bes AI,
 * which then confirms the details with the user before logging anything. */
export async function readReceipt(imageDataUrl: string): Promise<{ message?: string; error?: string }> {
  if (typeof imageDataUrl !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(imageDataUrl)) {
    return { error: "That file isn't a photo." };
  }
  if (imageDataUrl.length > MAX_IMAGE_CHARS) return { error: "That photo is too large. Try again." };

  try {
    const { text } = await quickCompletion(
      "vision",
      [
        {
          role: "user",
          content: [
            { type: "text", text: RECEIPT_PROMPT.replace("TODAY", manilaTodayISO()) },
            { type: "image_url", image_url: { url: imageDataUrl } },
          ],
        },
      ],
      { temperature: 0 }
    );
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return { error: "Couldn't read that receipt. Try a clearer photo, or type it in." };
    const r = JSON.parse(json) as Receipt;
    if (r.readable === false || (!r.total && !r.merchant)) {
      return { error: "Couldn't read that receipt. Try a clearer, closer photo, or type it in." };
    }

    const parts = [
      `Merchant: ${r.merchant || "unknown"}`,
      `Total: ${typeof r.total === "number" ? peso(r.total) : "unreadable"}`,
      `Date: ${r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : "not printed"}`,
    ];
    const items = (r.items ?? [])
      .filter((i) => i?.name)
      .slice(0, 8)
      .map((i) => (typeof i.amount === "number" ? `${i.name} ${peso(i.amount)}` : i.name));
    if (items.length > 0) parts.push(`Items: ${items.join(", ")}`);
    if (r.paidWith) parts.push(`Paid with: ${r.paidWith}`);
    return { message: `[Receipt photo] ${parts.join(". ")}.` };
  } catch (err) {
    console.error("Receipt reading failed:", err);
    if (err instanceof AiUnavailableError) return { error: "The photo reader is busy right now. Try again in a few minutes." };
    return { error: "Couldn't read that receipt right now. Try again, or type it in." };
  }
}

/** Voice note to text (Groq Whisper; handles Taglish). */
export async function transcribeAudio(formData: FormData): Promise<{ text?: string; error?: string }> {
  const file = formData.get("audio");
  if (!(file instanceof Blob) || file.size === 0) return { error: "No recording received." };
  if (file.size > MAX_AUDIO_BYTES) return { error: "That recording is too long. Keep it under a minute." };
  try {
    const type = file.type || "audio/webm";
    const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";
    const text = await transcribe(file, `voice.${ext}`);
    if (!text) return { error: "Didn't catch that. Try again, a bit closer to the mic." };
    return { text };
  } catch (err) {
    console.error("Transcription failed:", err);
    return { error: "Voice typing isn't available right now. Try again or type it." };
  }
}
