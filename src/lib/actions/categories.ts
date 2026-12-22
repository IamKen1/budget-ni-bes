"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordActivity } from "@/lib/actions/activity";
import { categorySnapshot } from "@/lib/activity-snapshots";

const categorySchema = z.object({
  name: z.string().trim().min(1, "Enter a category name.").max(60, "Category name is too long."),
  kind: z.enum(["EXPENSE", "SAVINGS"]),
  monthlyTarget: z.coerce.number().min(0, "Targets can't be negative.").optional(),
  goalTarget: z.coerce.number().min(0, "Targets can't be negative.").optional(),
});

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

// Category lists feed every page's pickers (new/edit transaction, loans, the
// dashboard), so refresh them all, not just /categories.
function revalidateCategories() {
  revalidatePath("/", "layout");
}

export async function createCategory(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  const result = categorySchema.safeParse({
    name: formData.get("name") ?? "",
    kind: formData.get("kind"),
    monthlyTarget: formData.get("monthlyTarget") || 0,
    goalTarget: formData.get("goalTarget") || 0,
  });
  if (!result.success) return { error: result.error.issues[0]?.message ?? "Check the category details." };
  const parsed = result.data;

  // Names are unique across both kinds and including archived ones — check
  // case-insensitively up front so the user gets a clear message instead of a
  // raw unique-constraint error.
  const existing = await prisma.category.findFirst({
    where: { name: { equals: parsed.name, mode: "insensitive" } },
  });
  if (existing) {
    const kindWord = existing.kind === "SAVINGS" ? "savings fund" : "expense category";
    return {
      error: existing.archived
        ? `"${existing.name}" already exists as an archived ${kindWord} — restore it from Archived below.`
        : `"${existing.name}" already exists as ${existing.kind === "SAVINGS" ? "a" : "an"} ${kindWord}.`,
    };
  }

  // max+1 rather than count: after an undo/delete, count can collide with an
  // existing sortOrder.
  const last = await prisma.category.aggregate({ where: { kind: parsed.kind }, _max: { sortOrder: true } });

  const monthlyTarget = parsed.monthlyTarget ?? 0;
  let category;
  try {
    category = await prisma.category.create({
      data: {
        name: parsed.name,
        kind: parsed.kind,
        monthlyTarget,
        goalTarget: parsed.kind === "SAVINGS" ? (parsed.goalTarget ?? 0) : 0,
        // Starts as an even split between the two cutoffs — adjustable later via
        // Edit target for categories that don't split evenly (e.g. "Jen CC").
        firstHalfTarget: Math.round((monthlyTarget / 2) * 100) / 100,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
  } catch (error) {
    // Two taps (or two phones) racing to add the same name.
    if (isUniqueViolation(error)) return { error: `"${parsed.name}" already exists.` };
    throw error;
  }

  const activity = await recordActivity({
    entity: "CATEGORY",
    action: "CREATE",
    entityId: category.id,
    summary: `Added category "${category.name}"`,
    after: categorySnapshot(category),
  });

  revalidateCategories();

  return { activityId: activity.id };
}

export async function toggleArchiveCategory(id: string, archived: boolean) {
  const before = await prisma.category.findUnique({ where: { id } });
  if (!before) return { error: "Category not found." };

  const category = await prisma.category.update({ where: { id }, data: { archived } });

  const activity = await recordActivity({
    entity: "CATEGORY",
    action: "UPDATE",
    entityId: id,
    summary: archived
      ? `Archived category "${category.name}"`
      : `Restored category "${category.name}"`,
    before: categorySnapshot(before),
    after: categorySnapshot(category),
  });

  revalidateCategories();

  return { activityId: activity.id };
}

const targetsSchema = z.object({
  id: z.string().min(1),
  monthlyTarget: z.coerce.number().min(0),
  goalTarget: z.coerce.number().min(0),
  // 1-15 cutoff's share of monthlyTarget (EXPENSE only) — the 16-end cutoff's
  // target is monthlyTarget - firstHalfTarget, so only one number is stored.
  firstHalfTarget: z.coerce.number().min(0).optional(),
  isCommittedSpend: z.coerce.boolean().optional(),
});

export async function updateCategoryTargets(formData: FormData): Promise<{ activityId?: string; error?: string }> {
  const result = targetsSchema.safeParse({
    id: formData.get("id"),
    monthlyTarget: formData.get("monthlyTarget") || 0,
    goalTarget: formData.get("goalTarget") || 0,
    firstHalfTarget: formData.get("firstHalfTarget") || undefined,
    isCommittedSpend: formData.get("isCommittedSpend") || undefined,
  });
  if (!result.success) return { error: "Targets can't be negative." };
  const parsed = result.data;

  const before = await prisma.category.findUnique({ where: { id: parsed.id } });
  if (!before) return { error: "Category not found." };

  const firstHalfTarget = Math.min(parsed.firstHalfTarget ?? parsed.monthlyTarget / 2, parsed.monthlyTarget);

  const category = await prisma.category.update({
    where: { id: parsed.id },
    data: {
      monthlyTarget: parsed.monthlyTarget,
      // Only savings funds have an overall goal — the expense edit form has no
      // goal field, so don't let it wipe one.
      goalTarget: before.kind === "SAVINGS" ? parsed.goalTarget : before.goalTarget,
      firstHalfTarget,
      isCommittedSpend: before.kind === "EXPENSE" ? (parsed.isCommittedSpend ?? false) : false,
    },
  });

  const activity = await recordActivity({
    entity: "CATEGORY",
    action: "UPDATE",
    entityId: parsed.id,
    summary: `Updated "${category.name}" targets`,
    before: categorySnapshot(before),
    after: categorySnapshot(category),
  });

  revalidateCategories();

  return { activityId: activity.id };
}
