import { NextResponse } from "next/server";
import { jsonError, withDevice } from "@/lib/device-auth";
import { getAiModelRows } from "@/lib/ai/model-rows";
import { recheckAiModels } from "@/lib/actions/ai-models";

// Re-checking probes every provider's models with a real call.
export const maxDuration = 60;

/** GET /api/bes/models → { rows }: the models Bes AI picked (Settings > Bes AI models). */
export const GET = withDevice(async () => {
  return NextResponse.json({ rows: await getAiModelRows() });
});

/** POST /api/bes/models → re-check every provider now, then { rows }. */
export const POST = withDevice(async () => {
  const result = await recheckAiModels();
  if (result.error) return jsonError(502, result.error);
  return NextResponse.json({ rows: await getAiModelRows() });
});
