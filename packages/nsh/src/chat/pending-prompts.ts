import { signal, untracked } from "nsh";
import type { InboxPrompt, MessageShell, PartShell } from "openchamber-native";
import { z } from "zod";

import { readContextPart } from "@/lib/messages/contextParts";
import type { Message, Metadata, Part } from "@/lib/opencode/model";

import { subscribeRuntimeInstanceEnded } from "../state/runtime-switch";

export type PendingPrompt = {
  sessionId: string;
  message: MessageShell;
  admitted: boolean;
  overdue: boolean;
  inbox?: "listed" | "own";
};

export type PendingContext = { sessionId: string; id: string; text: string; metadata?: Metadata };

const ECHO_GRACE_MS = 10_000;

const pending = signal<readonly PendingPrompt[]>([]);
const inbox = signal<{ sessionId: string; items: readonly InboxPrompt[] }>({ sessionId: "", items: [] });
export const inboxPrompts = inbox;
const contexts = signal<readonly PendingContext[]>([]);
const working = signal<ReadonlySet<string>>(new Set());
const texts = new Map<string, string>();
const files = new Map<string, string | null>();
const drawn = new Set<string>();

export const pendingPrompts = pending;
export const pendingContexts = contexts;

export const sendingSessions = working;

export const pendingPromptText = (partId: string): string | null => (pending().length > 0 ? texts.get(partId) ?? null : null);

export const pendingFile = (partId: string): string | null | undefined => (pending().length > 0 ? files.get(partId) : undefined);

export const isPendingPrompt = (messageId: string): boolean => pending().some((prompt) => prompt.message.id === messageId);

export const waitingPromptText = (messageId: string): string | null => {
  const prompt = find(messageId);
  return prompt ? prompt.message.parts.flatMap((part) => texts.get(part.id) ?? []).join("\n").trim() : null;
};

const preview = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, 160);

const waitingOf = (item: InboxPrompt) => (item.delivered ? undefined : item.steer ? "steer" : "queue");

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
  return { ...shell, target: part.filename, mime: part.mime, size: part.inlineImage?.size ?? 0, url: part.url?.startsWith("file:") ? part.url : undefined };
};

export function addPendingPrompt(input: { sessionID: string; message: Message; parts: Part[] }): void {
  const { message: sent } = input;
  if (sent.role === "synthetic") {
    const context = { sessionId: input.sessionID, id: sent.id, text: sent.text, metadata: sent.metadata };
    contexts.set([...untracked(contexts).filter((item) => item.id !== sent.id), context]);
    return;
  }
  if (sent.role !== "user" || find(sent.id)) return;
  for (const part of input.parts) {
    if (part.type === "text") texts.set(part.id, part.text);
    if (part.type !== "file") continue;
    if (part.url?.startsWith("data:")) files.set(part.id, part.url);
    else if (part.mime?.startsWith("image/")) files.set(part.id, null);
  }
  const message: MessageShell = {
    id: input.message.id,
    role: "user",
    created: input.message.time.created,
    parts: input.parts.flatMap((part) => shellOf(part) ?? []),
  };
  pending.set([...untracked(pending), { sessionId: input.sessionID, message, admitted: false, overdue: false }]);
  refreshWorking();
}

const inboxMessage = (item: InboxPrompt): MessageShell => {
  if (item.notice != null) return { id: item.id, role: "notice", created: item.created || Date.now(), parts: [], notice: item.notice };
  const part = { messageId: item.id, additions: 0, deletions: 0, hasDiff: false, hasUiBlock: false, size: 0, live: false };
  const text = { ...part, id: `${item.id}:text:0`, kind: "text", preview: preview(item.text) };
  texts.set(text.id, item.text);
  return {
    id: item.id,
    role: "user",
    created: item.created || Date.now(),
    scheduled: item.scheduled || undefined,
    parts: [text, ...item.files.map((file, at) => ({ ...part, id: `${item.id}:file:${at}`, kind: "file", target: file.name, mime: file.mime, size: file.size }))],
  };
};

const noticeRecord = z.object({ metadata: z.record(z.string(), z.json()).nullish() });
const isContext = ({ notice }: InboxPrompt): boolean =>
  notice != null && Boolean(readContextPart({ type: "text", metadata: noticeRecord.parse(JSON.parse(notice)).metadata ?? undefined }));

export function syncInboxPrompts(sessionId: string, items: readonly InboxPrompt[]): void {
  inbox.set({ sessionId, items });
  const listed = new Map(items.map((item) => [item.id, item]));
  for (const { sessionId: owner, message, inbox } of untracked(pending)) {
    if (owner === sessionId && inbox && !listed.has(message.id)) dropPendingPrompt(message.id);
  }
  const current = untracked(pending);
  const known = new Set(current.map((prompt) => prompt.message.id));
  const next = current.map((prompt): PendingPrompt => {
    const item = prompt.sessionId === sessionId ? listed.get(prompt.message.id) : undefined;
    if (!item) return prompt;
    const waiting = waitingOf(item);
    if (prompt.inbox && prompt.message.waiting === waiting) return prompt;
    return { ...prompt, inbox: prompt.inbox ?? "own", message: { ...prompt.message, waiting } };
  });
  for (const item of items) {
    if (known.has(item.id) || item.delivered || isContext(item)) continue;
    next.push({ sessionId, message: { ...inboxMessage(item), waiting: waitingOf(item) }, admitted: true, overdue: true, inbox: "listed" });
  }
  if (next.length === current.length && next.every((prompt, at) => prompt === current[at])) return;
  pending.set(next);
  refreshWorking();
}

export function dropUnreadInboxPrompts(sessionId: string): void {
  for (const { sessionId: owner, message, inbox } of untracked(pending)) {
    if (owner === sessionId && inbox && !message.waiting) dropPendingPrompt(message.id);
  }
}

export function dropPendingContexts(messageIds: ReadonlySet<string>): void {
  const current = untracked(contexts);
  if (current.some((item) => messageIds.has(item.id))) contexts.set(current.filter((item) => !messageIds.has(item.id)));
}

export function dropPendingPrompt(messageId: string): void {
  const prompt = find(messageId);
  if (!prompt) return;
  for (const part of prompt.message.parts) {
    texts.delete(part.id);
    files.delete(part.id);
  }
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

subscribeRuntimeInstanceEnded(() => {
  pending.set([]);
  contexts.set([]);
  inbox.set({ sessionId: "", items: [] });
  texts.clear();
  files.clear();
  drawn.clear();
  refreshWorking();
});

export function notePendingPromptDrawn(messageId: string): void {
  drawn.add(messageId);
}

export function notePendingPromptsHidden(messageIds: Iterable<string>): void {
  for (const id of messageIds) {
    drawn.delete(id);
    if (find(id)?.admitted) dropPendingPrompt(id);
  }
}
