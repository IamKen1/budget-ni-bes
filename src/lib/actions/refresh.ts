"use server";

import { revalidatePath } from "next/cache";

export async function refreshAppData() {
  revalidatePath("/", "layout");
}
