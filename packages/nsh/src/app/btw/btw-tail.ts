import type { MessageShell, TranscriptChange } from "openchamber-native";

import { readSessionNotice } from "@/lib/opencode/session-notices";

import { timelineMessage } from "../../chat/turns";

const isSessionNotice = (message: MessageShell): boolean => message.role === "notice" && readSessionNotice(timelineMessage(message)) !== undefined;

export function createBtwTail(boundaryMessageID: string | null, dropNotices: boolean) {
  const hidden = new Set<string>();
  const withoutNotices = (messages: readonly MessageShell[]): MessageShell[] => messages.filter((message) => {
    if (!dropNotices || !isSessionNotice(message)) return true;
    hidden.add(message.id);
    return false;
  });
  const tail = (messages: readonly MessageShell[]): MessageShell[] => {
    hidden.clear();
    const at = boundaryMessageID ? messages.findIndex((message) => message.id === boundaryMessageID) : -1;
    for (const message of messages.slice(0, at + 1)) hidden.add(message.id);
    return withoutNotices(messages.slice(at + 1));
  };
  const keep = (change: TranscriptChange): TranscriptChange | null => {
    if ((change.kind === "replace" || change.kind === "prepend") && change.messages) return { ...change, messages: tail(change.messages) };
    if ((change.kind === "message" || change.kind === "removed") && change.message && hidden.has(change.message.id)) return null;
    if (change.kind === "message" && change.message && withoutNotices([change.message]).length === 0) return null;
    if (change.kind === "part" && change.part && hidden.has(change.part.messageId)) return null;
    return change;
  };
  return { tail, keep };
}
