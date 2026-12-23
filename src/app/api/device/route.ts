import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withDevice } from "@/lib/device-auth";

/** GET /api/device → every paired (not removed) phone, like Settings > Phones on the web. */
export const GET = withDevice(async (_request, device) => {
  const rows = await prisma.device.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({
    devices: rows.map((d) => ({
      id: d.id,
      name: d.name,
      pairedAt: d.createdAt.toISOString(),
      lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
      current: d.id === device.id,
    })),
  });
});
