import { NextResponse } from "next/server";
import { jsonError, withDevice } from "@/lib/device-auth";
import { transcribeAudio } from "@/lib/actions/bes-media";

export const maxDuration = 60;

/** POST /api/bes/voice, multipart form with an `audio` file → { text } or { error }. */
export const POST = withDevice(async (request) => {
  const form = await request.formData().catch(() => null);
  if (!form) return jsonError(400, "No recording received.");
  const result = await transcribeAudio(form);
  return NextResponse.json(result, { status: result.error ? 422 : 200 });
});
