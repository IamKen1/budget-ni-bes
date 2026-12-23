import { NextResponse } from "next/server";
import { withDevice } from "@/lib/device-auth";
import { getRecentActivity } from "@/lib/actions/activity";

const PAGE_SIZE = 20;

/** GET /api/activity?page=N → the "who did what" log, newest first (Settings > Recent actions). */
export const GET = withDevice(async (request) => {
  const page = Math.max(1, Number(new URL(request.url).searchParams.get("page")) || 1);
  const activity = await getRecentActivity(page, PAGE_SIZE);
  return NextResponse.json(activity);
});
