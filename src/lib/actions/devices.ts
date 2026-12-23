"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";

/** Settings > Phones: remove a paired phone. Its token stops working right away. */
export async function revokeDevice(id: string): Promise<{ success?: true; error?: string }> {
  const result = await prisma.device.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) return { error: "That phone was already removed." };
  revalidatePath("/settings");
  return { success: true };
}
