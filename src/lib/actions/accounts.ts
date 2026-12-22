"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordActivity } from "@/lib/actions/activity";
import { accountSnapshot } from "@/lib/activity-snapshots";

const accountSchema = z.object({
  name: z.string().trim().min(1, "Enter an account name.").max(60, "Account name is too long."),
  type: z.enum(["BANK", "CASH", "EWALLET"]),
  openingBalance: z.coerce.number().min(0).optional(),
});

/** Case-insensitive name lookup — "maribank" and "Maribank" are the same account to a human,
 * and the DB's unique constraint would otherwise throw a raw error on an exact match. */
async function findAccountByName(name: string) {
  return prisma.account.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export async function createAccount(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  const parsed = accountSchema.safeParse({
    name: formData.get("name") ?? "",
    type: formData.get("type"),
    openingBalance: formData.get("openingBalance") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the account details." };
  const data = parsed.data;

  const existing = await findAccountByName(data.name);
  if (existing) {
    return {
      error: existing.archived
        ? `"${existing.name}" already exists but is archived — restore it instead.`
        : `An account named "${existing.name}" already exists.`,
    };
  }

  // max+1 rather than count: after an undo/delete, count can collide with an
  // existing sortOrder, and two equal sortOrders make Move up/down do nothing.
  const last = await prisma.account.aggregate({ _max: { sortOrder: true } });

  let account;
  try {
    account = await prisma.account.create({
      data: {
        name: data.name,
        type: data.type,
        openingBalance: data.openingBalance ?? 0,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
  } catch (error) {
    // Two taps (or two phones) racing to add the same name.
    if (isUniqueViolation(error)) return { error: `An account named "${data.name}" already exists.` };
    throw error;
  }

  const activity = await recordActivity({
    entity: "ACCOUNT",
    action: "CREATE",
    entityId: account.id,
    summary: `Added account "${account.name}"`,
    after: accountSnapshot(account),
  });

  revalidatePath("/", "layout");

  return { activityId: activity.id };
}

export async function toggleArchiveAccount(id: string, archived: boolean) {
  const before = await prisma.account.findUnique({ where: { id } });
  if (!before) return { error: "Account not found." };

  const account = await prisma.account.update({ where: { id }, data: { archived } });

  const activity = await recordActivity({
    entity: "ACCOUNT",
    action: "UPDATE",
    entityId: id,
    summary: archived ? `Archived account "${account.name}"` : `Restored account "${account.name}"`,
    before: accountSnapshot(before),
    after: accountSnapshot(account),
  });

  // Account lists feed every page's pickers (new/edit transaction, loans),
  // so refresh them all, not just /accounts.
  revalidatePath("/", "layout");

  return { activityId: activity.id };
}

const nameSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
});

export async function updateAccountName(formData: FormData) {
  const result = nameSchema.safeParse({
    id: formData.get("id"),
    name: formData.get("name") ?? "",
  });
  if (!result.success) return { error: "Enter a name (up to 60 characters)." };
  const parsed = result.data;

  const before = await prisma.account.findUnique({ where: { id: parsed.id } });
  if (!before) return { error: "Account not found." };

  const existing = await findAccountByName(parsed.name);
  if (existing && existing.id !== parsed.id) {
    return { error: `An account named "${existing.name}" already exists.` };
  }

  let account;
  try {
    account = await prisma.account.update({
      where: { id: parsed.id },
      data: { name: parsed.name },
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { error: `An account named "${parsed.name}" already exists.` };
    throw error;
  }

  const activity = await recordActivity({
    entity: "ACCOUNT",
    action: "UPDATE",
    entityId: parsed.id,
    summary: `Renamed account "${before.name}" to "${account.name}"`,
    before: accountSnapshot(before),
    after: accountSnapshot(account),
  });

  // Account lists feed every page's pickers (new/edit transaction, loans),
  // so refresh them all, not just /accounts.
  revalidatePath("/", "layout");

  return { activityId: activity.id };
}

export async function moveAccount(id: string, direction: "up" | "down") {
  const accounts = await prisma.account.findMany({ orderBy: { sortOrder: "asc" } });
  const index = accounts.findIndex((a) => a.id === id);
  if (index === -1) return { error: "Account not found." };

  // Swap with the nearest neighbor of the same archived state: archived
  // accounts are hidden from the wallet order, so moving past one would look
  // like the button did nothing.
  const step = direction === "up" ? -1 : 1;
  let swapIndex = index + step;
  while (swapIndex >= 0 && swapIndex < accounts.length && accounts[swapIndex].archived !== accounts[index].archived) {
    swapIndex += step;
  }
  if (swapIndex < 0 || swapIndex >= accounts.length) return {};

  // Rewrite every sortOrder as its position after the swap, instead of swapping
  // the two values: if two accounts ever share a sortOrder (older data, or one
  // added after an undo), swapping equal numbers would silently do nothing.
  const reordered = [...accounts];
  [reordered[index], reordered[swapIndex]] = [reordered[swapIndex], reordered[index]];

  await prisma.$transaction(
    reordered
      .map((a, i) => ({ a, i }))
      .filter(({ a, i }) => a.sortOrder !== i)
      .map(({ a, i }) => prisma.account.update({ where: { id: a.id }, data: { sortOrder: i } }))
  );

  // Account lists feed every page's pickers (new/edit transaction, loans),
  // so refresh them all, not just /accounts.
  revalidatePath("/", "layout");

  return {};
}

const targetSchema = z.object({
  id: z.string().min(1),
  monthlyTarget: z.coerce.number().min(0),
  openingBalance: z.coerce.number().min(0).optional(),
});

export async function updateAccountTarget(formData: FormData) {
  const result = targetSchema.safeParse({
    id: formData.get("id"),
    monthlyTarget: formData.get("monthlyTarget") || 0,
    openingBalance: formData.get("openingBalance") || undefined,
  });
  if (!result.success) return { error: "Amounts can't be negative." };
  const parsed = result.data;

  const before = await prisma.account.findUnique({ where: { id: parsed.id } });
  if (!before) return { error: "Account not found." };

  const account = await prisma.account.update({
    where: { id: parsed.id },
    data: {
      monthlyTarget: parsed.monthlyTarget,
      ...(parsed.openingBalance !== undefined ? { openingBalance: parsed.openingBalance } : {}),
    },
  });

  const activity = await recordActivity({
    entity: "ACCOUNT",
    action: "UPDATE",
    entityId: parsed.id,
    summary: `Updated "${account.name}" target to ${parsed.monthlyTarget}`,
    before: accountSnapshot(before),
    after: accountSnapshot(account),
  });

  // Account lists feed every page's pickers (new/edit transaction, loans),
  // so refresh them all, not just /accounts.
  revalidatePath("/", "layout");

  return { activityId: activity.id };
}
