import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, withDevice } from "@/lib/device-auth";
import { readReceipt } from "@/lib/actions/bes-media";

export const maxDuration = 60;

const receiptSchema = z.object({
  /** data:image/jpeg|png|webp;base64,... (readReceipt checks the type and size). */
  image: z.string().min(1),
});

/** POST /api/bes/receipt { image } → { message } or { error }. The message goes
 * to /api/bes/chat as the user's next turn, like the web chat does. */
export const POST = withDevice(async (request) => {
  const parsed = receiptSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "No photo received.");
  const result = await readReceipt(parsed.data.image);
  return NextResponse.json(result, { status: result.error ? 422 : 200 });
});
