import type { MessageShell } from "openchamber-native";
import { z } from "zod";

import type { Metadata } from "@/lib/opencode/model";

const noteSchema = z.object({
  replyMessageID: z.string().min(1),
  command: z.string().min(1),
  shellMessageID: z.string().min(1),
});
type ReplyCommandNote = z.infer<typeof noteSchema>;

const metadataSchema = z.object({ openchamberReplyCommand: noteSchema });
const noticeSchema = z.object({ metadata: z.record(z.string(), z.json()).nullish() });

export function readReplyCommandNote(metadata: Metadata | null | undefined): ReplyCommandNote | null {
  const parsed = metadataSchema.safeParse(metadata);
  return parsed.success ? parsed.data.openchamberReplyCommand : null;
}

function noteOf(message: MessageShell): ReplyCommandNote | null {
  if (message.role !== "notice" || !message.notice?.includes("openchamberReplyCommand")) return null;
  const notice = noticeSchema.safeParse(JSON.parse(message.notice));
  return notice.success ? readReplyCommandNote(notice.data.metadata) : null;
}

const startedShells = new Map<string, string>();

export const noteReplyCommandShell = (note: ReplyCommandNote): void => {
  startedShells.set(note.shellMessageID, note.replyMessageID);
};

export function dropReplyCommandRows(messages: readonly MessageShell[]): readonly MessageShell[] {
  const replyOfShell = new Map(startedShells);
  const replies = new Set<string>();
  for (const message of messages) {
    if (message.role === "assistant") replies.add(message.id);
    const note = noteOf(message);
    if (note) {
      replyOfShell.set(note.shellMessageID, note.replyMessageID);
    }
  }
  if (replyOfShell.size === 0) return messages;
  const kept = messages.filter((message) => {
    if (message.role !== "shell") return true;
    const reply = replyOfShell.get(message.id);
    return reply === undefined || !replies.has(reply);
  });
  return kept.length === messages.length ? messages : kept;
}
