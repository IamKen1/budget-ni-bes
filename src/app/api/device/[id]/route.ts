import { NextResponse } from "next/server";
import { jsonError, withDevice } from "@/lib/device-auth";
import { revokeDevice } from "@/lib/actions/devices";

/** DELETE /api/device/<id> → removes another paired phone (Settings > Phones). */
export const DELETE = withDevice(async (request) => {
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? "");
  if (!id) return jsonError(400, "Which phone?");
  const result = await revokeDevice(id);
  if (result.error) return jsonError(404, result.error);
  return NextResponse.json({ ok: true });
});
