import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { draftFromContextPayload, readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import { opencodeClient } from "@/lib/opencode/client";
import type { Metadata, TextPart } from "@/lib/opencode/model";

import { memo } from "../state/bind";
import { KEPT_CHATS } from "../stores/row-snapshot";
import { dropPendingContexts, pendingContexts, pendingPrompts } from "./pending-prompts";

export type ContextRecord = { id: string; text: string; metadata?: Metadata };

export type PromptContext = { part: TextPart; payload: ContextPartPayload };

const LINK_KINDS: ReadonlySet<ContextPartPayload["kind"]> = new Set([
  "session", "session-message", "repository-issue", "repository-discussion", "change-request", "tracker-item",
]);
const hasCard = (payload: ContextPartPayload) => draftFromContextPayload(payload) !== null;
export const withCards = (contexts: readonly PromptContext[]) => contexts.filter(({ payload }) => hasCard(payload));

export type LoadContexts = (sessionId: string, directory: string | null) => Promise<readonly ContextRecord[]>;

const CONTEXT_LIMIT = 200;
const NONE: readonly PromptContext[] = [];

export const loadContextRecords: LoadContexts = async (sessionId, directory) => {
  const page = await opencodeClient
    .getScopedSdkClient(directory)
    .message.list({ sessionID: sessionId, type: "synthetic", order: "desc", limit: CONTEXT_LIMIT });
  return page.data.flatMap((message) => (message.type === "synthetic"
    ? [{ id: message.id, text: message.text, metadata: message.metadata }]
    : []));
};

const ascending = (left: { id: string }, right: { id: string }) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export function contextsByPrompt(
  sessionId: string,
  records: readonly ContextRecord[],
  promptIds: readonly string[],
): ReadonlyMap<string, readonly PromptContext[]> {
  const prompts = [...promptIds].sort();
  const byPrompt = new Map<string, PromptContext[]>();
  for (const record of [...records].sort(ascending)) {
    const part: TextPart = {
      id: `ctx:${record.id}`,
      sessionID: sessionId,
      messageID: record.id,
      type: "text",
      text: record.text,
      metadata: record.metadata,
    };
    const payload = readContextPart(part);
    if (!payload || !(hasCard(payload) || LINK_KINDS.has(payload.kind))) continue;
    const owner = prompts.find((id) => id > record.id);
    if (owner === undefined) continue;
    const owned = byPrompt.get(owner);
    if (owned) owned.push({ part, payload });
    else byPrompt.set(owner, [{ part, payload }]);
  }
  return byPrompt;
}

const sameIds = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id, at) => id === right[at]);

export function createMessageContexts(input: {
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  prompts: () => readonly string[];
  load: LoadContexts | undefined;
}): (messageId: string) => readonly PromptContext[] {
  const loaded = signal<{ sessionId: string; records: readonly ContextRecord[] } | null>(null);
  const prompts = memo(input.prompts, sameIds);
  const newest = memo(() => prompts().at(-1) ?? null);
  const newestIsPending = memo(() => pendingPrompts().some((prompt) => prompt.message.id === newest()));
  const recent = new Map<string, readonly ContextRecord[]>();
  let ticket = 0;

  effect(() => {
    const sessionId = input.sessionId();
    const prompt = newest();
    const mine = (ticket += 1);
    const load = input.load;
    if (!load || !sessionId || !prompt || newestIsPending()) return;
    void load(sessionId, untracked(input.directory))
      .then((records) => {
        if (mine !== ticket) return;
        recent.delete(sessionId);
        recent.set(sessionId, records);
        for (const id of recent.keys()) if (recent.size > KEPT_CHATS) recent.delete(id);
        loaded.set({ sessionId, records });
        dropPendingContexts(new Set(records.map((record) => record.id)));
      })
      .catch((error: Error) => console.warn("[chat] failed to read the prompts' comments:", error));
  });
  cleanup(() => {
    ticket += 1;
  });

  const byPrompt = memo(() => {
    const current = loaded();
    const sessionId = input.sessionId();
    if (!sessionId) return null;
    const records = current?.sessionId === sessionId ? current.records : recent.get(sessionId) ?? [];
    const known = new Set(records.map((record) => record.id));
    const pending = pendingContexts().filter((context) => context.sessionId === sessionId && !known.has(context.id));
    return records.length + pending.length > 0 ? contextsByPrompt(sessionId, [...records, ...pending], prompts()) : null;
  });
  return (messageId) => byPrompt()?.get(messageId) ?? NONE;
}
