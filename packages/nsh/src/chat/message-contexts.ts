import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { draftFromContextPayload, readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import { opencodeClient } from "@/lib/opencode/client";
import type { Metadata, TextPart } from "@/lib/opencode/model";

import { memo } from "../state/bind";

export type ContextRecord = { id: string; text: string; metadata?: Metadata };

export type PromptContext = { part: TextPart; payload: ContextPartPayload };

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
    if (!payload || !draftFromContextPayload(payload)) continue;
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
  let ticket = 0;

  effect(() => {
    const sessionId = input.sessionId();
    const prompt = newest();
    const mine = (ticket += 1);
    const load = input.load;
    if (!load || !sessionId || !prompt) return;
    void load(sessionId, untracked(input.directory))
      .then((records) => {
        if (mine === ticket) loaded.set({ sessionId, records });
      })
      .catch((error: Error) => console.warn("[chat] failed to read the prompts' comments:", error));
  });
  cleanup(() => {
    ticket += 1;
  });

  const byPrompt = memo(() => {
    const current = loaded();
    const sessionId = input.sessionId();
    return current && current.sessionId === sessionId ? contextsByPrompt(sessionId, current.records, prompts()) : null;
  });
  return (messageId) => byPrompt()?.get(messageId) ?? NONE;
}
