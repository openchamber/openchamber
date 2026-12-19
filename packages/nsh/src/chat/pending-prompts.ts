import { signal, untracked } from "nsh";
import type { MessageShell, PartShell } from "openchamber-native";

import type { Message, Metadata, Part } from "@/lib/opencode/model";

export type PendingPrompt = {
  sessionId: string;
  message: MessageShell;
  admitted: boolean;
  overdue: boolean;
};

export type PendingContext = { sessionId: string; id: string; text: string; metadata?: Metadata };

const ECHO_GRACE_MS = 10_000;

const pending = signal<readonly PendingPrompt[]>([]);
const contexts = signal<readonly PendingContext[]>([]);
const working = signal<ReadonlySet<string>>(new Set());
const texts = new Map<string, string>();
const drawn = new Set<string>();

export const pendingPrompts = pending;
export const pendingContexts = contexts;

export const sendingSessions = working;

export const pendingPromptText = (partId: string): string | null => (pending().length > 0 ? texts.get(partId) ?? null : null);

const preview = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, 160);

const refreshWorking = () => {
  const next = new Set(untracked(pending).filter((prompt) => !prompt.overdue).map((prompt) => prompt.sessionId));
  const current = untracked(working);
  if (next.size !== current.size || [...next].some((id) => !current.has(id))) working.set(next);
};

const find = (messageId: string) => untracked(pending).find((prompt) => prompt.message.id === messageId);

const shellOf = (part: Part): PartShell | null => {
  if (part.type !== "text" && part.type !== "file") return null;
  const shell = { id: part.id, messageId: part.messageID, kind: part.type, additions: 0, deletions: 0, hasDiff: false, hasUiBlock: false, size: 0, live: false };
  if (part.type === "text") return { ...shell, preview: preview(part.text) };
  return { ...shell, target: part.filename, mime: part.mime, size: part.inlineImage?.size ?? 0 };
};

export function addPendingPrompt(input: { sessionID: string; message: Message; parts: Part[] }): void {
  const { message: sent } = input;
  if (sent.role === "synthetic") {
    const context = { sessionId: input.sessionID, id: sent.id, text: sent.text, metadata: sent.metadata };
    contexts.set([...untracked(contexts).filter((item) => item.id !== sent.id), context]);
    return;
  }
  if (sent.role !== "user" || find(sent.id)) return;
  for (const part of input.parts) if (part.type === "text") texts.set(part.id, part.text);
  const message: MessageShell = {
    id: input.message.id,
    role: "user",
    created: input.message.time.created,
    parts: input.parts.flatMap((part) => shellOf(part) ?? []),
  };
  pending.set([...untracked(pending), { sessionId: input.sessionID, message, admitted: false, overdue: false }]);
  refreshWorking();
}

export function dropPendingContexts(messageIds: ReadonlySet<string>): void {
  const current = untracked(contexts);
  if (current.some((item) => messageIds.has(item.id))) contexts.set(current.filter((item) => !messageIds.has(item.id)));
}

export function dropPendingPrompt(messageId: string): void {
  const prompt = find(messageId);
  if (!prompt) return;
  for (const part of prompt.message.parts) texts.delete(part.id);
  drawn.delete(messageId);
  pending.set(untracked(pending).filter((item) => item !== prompt));
  refreshWorking();
}

const update = (messageId: string, change: Partial<Pick<PendingPrompt, "admitted" | "overdue">>) => {
  pending.set(untracked(pending).map((item) => (item.message.id === messageId ? { ...item, ...change } : item)));
};

export function admitPendingPrompt(messageId: string): void {
  if (!find(messageId)) return;
  if (!drawn.has(messageId)) {
    dropPendingPrompt(messageId);
    return;
  }
  update(messageId, { admitted: true });
  setTimeout(() => {
    if (!find(messageId)) return;
    update(messageId, { overdue: true });
    refreshWorking();
  }, ECHO_GRACE_MS);
}

export function notePendingPromptDrawn(messageId: string): void {
  drawn.add(messageId);
}

export function notePendingPromptsHidden(messageIds: Iterable<string>): void {
  for (const id of messageIds) {
    drawn.delete(id);
    if (find(id)?.admitted) dropPendingPrompt(id);
  }
}
