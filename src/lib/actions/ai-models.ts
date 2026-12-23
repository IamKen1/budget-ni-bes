"use server";

import { revalidatePath } from "next/cache";
import { rediscoverAll } from "@/lib/ai/models";

export async function recheckAiModels(): Promise<{ error?: string }> {
  try {
    await rediscoverAll();
  } catch (err) {
    console.error("Re-checking AI models failed:", err);
    return { error: "Couldn't re-check the models right now." };
  }
  revalidatePath("/settings");
  return {};
}
