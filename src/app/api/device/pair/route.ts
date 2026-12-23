import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isValidPasscode } from "@/lib/auth";
import { hashDeviceToken, jsonError, newDeviceToken } from "@/lib/device-auth";

const pairSchema = z.object({
  passcode: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(60),
});

/** Pair a phone: the app passcode once, in exchange for a device token. */
export async function POST(request: Request) {
  const parsed = pairSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Enter the passcode and a name for this phone.");

  if (!(await isValidPasscode(parsed.data.passcode))) {
    // Slow down guessing a little.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return jsonError(401, "Wrong passcode.");
  }

  const token = newDeviceToken();
  const device = await prisma.device.create({
    data: { name: parsed.data.name, tokenHash: hashDeviceToken(token), lastSeenAt: new Date() },
  });

  return NextResponse.json({ token, device: { id: device.id, name: device.name } });
}
