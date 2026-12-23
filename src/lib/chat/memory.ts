import { prisma } from "@/lib/prisma";

const MAX_NOTES = 40;

/** The notes the family asked Bes AI to remember, as a system message, or null
 * when there are none. Each line carries its id so a note can be removed. */
export async function getMemoryNotes(): Promise<string | null> {
  const rows = await prisma.aiMemory.findMany({ orderBy: { createdAt: "asc" }, take: MAX_NOTES });
  if (rows.length === 0) return null;
  return (
    "Things the family asked you to remember. Follow them unless they say otherwise now; each starts with its id for manage_memory remove:\n" +
    rows.map((r) => `- [${r.id}] ${r.content}`).join("\n")
  );
}

export async function manageMemory(args: { action: "add" | "remove" | "list"; content?: string; id?: string }) {
  if (args.action === "list") {
    const rows = await prisma.aiMemory.findMany({ orderBy: { createdAt: "asc" } });
    return { notes: rows.map((r) => ({ id: r.id, note: r.content, saved: r.createdAt.toISOString().slice(0, 10) })) };
  }
  if (args.action === "add") {
    const content = args.content?.trim();
    if (!content) return { error: "Nothing to remember: content is empty." };
    if (content.length > 300) return { error: "Keep a note under 300 characters." };
    const count = await prisma.aiMemory.count();
    if (count >= MAX_NOTES) return { error: `Already ${MAX_NOTES} notes saved. Ask which old one to remove first.` };
    const row = await prisma.aiMemory.create({ data: { content } });
    return { success: true, saved: { id: row.id, note: row.content } };
  }
  if (args.action === "remove") {
    if (args.id) {
      const deleted = await prisma.aiMemory.deleteMany({ where: { id: args.id } });
      return deleted.count > 0 ? { success: true } : { error: "No note with that id. Call manage_memory list first." };
    }
    if (args.content) {
      const matches = await prisma.aiMemory.findMany({
        where: { content: { contains: args.content, mode: "insensitive" } },
      });
      if (matches.length === 1) {
        await prisma.aiMemory.delete({ where: { id: matches[0].id } });
        return { success: true, removed: matches[0].content };
      }
      return {
        error: matches.length === 0 ? "No note matches that." : "More than one note matches; ask which one.",
        matches: matches.map((m) => ({ id: m.id, note: m.content })),
      };
    }
    return { error: "Give the id (or some text) of the note to remove." };
  }
  return { error: "Unknown action." };
}
