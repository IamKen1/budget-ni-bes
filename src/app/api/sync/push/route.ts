import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { jsonError, withDevice } from "@/lib/device-auth";
import { MAX_PUSH_OPS, pushChanges, pushSchema } from "@/lib/sync";

/** POST /api/sync/push { sentAt, ops: [...] } → { results: [{ opId, status, ... }] } */
export const POST = withDevice(async (request, device) => {
  const parsed = pushSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return jsonError(400, `Bad push (at most ${MAX_PUSH_OPS} ops): ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }

  const { results, changed } = await pushChanges(parsed.data, device);
  // The web pages show the new data on their next load.
  if (changed) revalidatePath("/", "layout");
  return NextResponse.json({ results });
});
