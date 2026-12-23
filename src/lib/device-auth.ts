import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Auth for the native phone app. A phone pairs once with the app passcode
 * (POST /api/device/pair) and gets a long-lived random token; the server only
 * keeps its SHA-256 hash. Every phone API call sends
 * `Authorization: Bearer <token>`. These routes are let through src/proxy.ts
 * (which only knows the web's session cookie), so each one must check the
 * token itself: wrap the handler in `withDevice`.
 */

export type PairedDevice = { id: string; name: string };

// Don't write lastSeenAt on every request: once every few minutes is plenty.
const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

export function newDeviceToken(): string {
  return `bnb_${randomBytes(32).toString("base64url")}`;
}

export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function deviceFromRequest(request: Request): Promise<PairedDevice | null> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return null;

  const device = await prisma.device.findUnique({ where: { tokenHash: hashDeviceToken(match[1]) } });
  if (!device || device.revokedAt) return null;

  if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() > LAST_SEEN_EVERY_MS) {
    await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  }
  return { id: device.id, name: device.name };
}

export function jsonError(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

/** Runs the handler only for a paired, not-revoked phone; 401 otherwise. */
export function withDevice(handler: (request: Request, device: PairedDevice) => Promise<Response>) {
  return async (request: Request) => {
    const device = await deviceFromRequest(request);
    if (!device) return jsonError(401, "This phone isn't paired, or it was removed. Pair it again.");
    return handler(request, device);
  };
}
