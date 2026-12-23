import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, withDevice } from "@/lib/device-auth";
import { undoActivity } from "@/lib/actions/activity";

const undoSchema = z.object({ id: z.string().min(1).max(100) });

/** POST /api/activity/undo { id } → { success: true } | { error }. The phone pulls the result on its next sync. */
export const POST = withDevice(async (request) => {
  const parsed = undoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Bad undo request.");
  const result = await undoActivity(parsed.data.id);
  return NextResponse.json(result);
});
