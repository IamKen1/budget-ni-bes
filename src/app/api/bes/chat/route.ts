import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, withDevice } from "@/lib/device-auth";
import { sendChatMessage } from "@/lib/actions/chat";

// Same as the web chat: a slow model chain can take a while.
export const maxDuration = 60;

const chatSchema = z.object({
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(8000),
      })
    )
    .min(1)
    .max(60),
});

/** POST /api/bes/chat { history } → { reply }. Online only. */
export const POST = withDevice(async (request) => {
  const parsed = chatSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "Bad chat request.");
  const reply = await sendChatMessage(parsed.data.history);
  return NextResponse.json({ reply });
});
