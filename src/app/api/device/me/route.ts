import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withDevice } from "@/lib/device-auth";

/** "This phone" settings: who this phone is paired as. */
export const GET = withDevice(async (_request, device) => {
  const row = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
  return NextResponse.json({
    id: row.id,
    name: row.name,
    pairedAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
  });
});

/** "Remove this phone": revokes its token. It has to pair again to sync. */
export const DELETE = withDevice(async (_request, device) => {
  await prisma.device.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
  return NextResponse.json({ ok: true });
});
