import { NextResponse } from "next/server";
import { jsonError, withDevice } from "@/lib/device-auth";
import { pullChanges } from "@/lib/sync";

/** GET /api/sync/pull?since=<cursor from the last pull>. No `since` = everything. */
export const GET = withDevice(async (request) => {
  const since = new URL(request.url).searchParams.get("since");
  let sinceDate: Date | null = null;
  if (since) {
    sinceDate = new Date(since);
    if (Number.isNaN(sinceDate.getTime())) return jsonError(400, "Bad cursor.");
  }
  return NextResponse.json(await pullChanges(sinceDate));
});
