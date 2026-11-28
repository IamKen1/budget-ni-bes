"use server";

import dayjs from "dayjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { describeCutoff, naturalCutoffStart, nextCutoffBoundary } from "@/lib/queries";

/**
 * Starts the next cutoff early — for when salary lands before the usual 15th /
 * end of month. `startsOn` (YYYY-MM-DD) is the day the new cutoff begins; it
 * must fall inside the cutoff before it, and not on a normal start day (the
 * 1st or the 15th), which would just be the normal schedule.
 */
export async function advanceCutoff(startsOn: string): Promise<{ error?: string; label?: string }> {
  const day = dayjs(startsOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !day.isValid()) {
    return { error: "Pick a valid date." };
  }
  if (day.date() === 1 || day.date() === 15) {
    return { error: "That's already a normal cutoff start — nothing to advance." };
  }

  const start = day.startOf("day");
  const boundary = nextCutoffBoundary(naturalCutoffStart(start.toDate()));
  await prisma.cutoffAdvance.upsert({
    where: { boundary },
    create: { boundary, startsOn: start.toDate() },
    update: { startsOn: start.toDate() },
  });

  revalidatePath("/", "layout");
  return { label: describeCutoff(boundary).label };
}

/** Removes an early start, putting that cutoff back on its normal schedule. */
export async function cancelCutoffAdvance(id: string): Promise<void> {
  await prisma.cutoffAdvance.deleteMany({ where: { id } });
  revalidatePath("/", "layout");
}
