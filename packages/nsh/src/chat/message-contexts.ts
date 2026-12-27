import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { draftFromContextPayload, readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { Message, Metadata, TextPart } from "@/lib/opencode/model";

import { memo } from "../state/bind";
import { dropPendingContexts, pendingContexts } from "./pending-prompts";

export type ContextRecord = { id: string; text: string; metadata?: Metadata };

export type PromptContext = { part: TextPart; payload: ContextPartPayload };

const LINK_KINDS: ReadonlySet<ContextPartPayload["kind"]> = new Set([
  "session", "session-message", "repository-issue", "repository-discussion", "change-request", "tracker-item", "guest-issue", "guest-pr",
]);
const hasCard = (payload: ContextPartPayload) => draftFromContextPayload(payload) !== null;
export const withCards = (contexts: readonly PromptContext[]) => contexts.filter(({ payload }) => hasCard(payload));

const NONE: readonly PromptContext[] = [];

export const contextRecords = (messages: readonly Message[]): ContextRecord[] => messages.flatMap((message) => (
  message.role === "synthetic" && message.metadata ? [{ id: message.id, text: message.text, metadata: message.metadata }] : []));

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
  prompts: () => readonly string[];
  notices: () => readonly Message[];
}): (messageId: string) => readonly PromptContext[] {
  const prompts = memo(input.prompts, sameIds);
  const records = memo(() => contextRecords(input.notices()));

  effect(() => {
    const known = new Set(records().map((record) => record.id));
    if (pendingContexts().some((context) => known.has(context.id))) untracked(() => dropPendingContexts(known));
  });

  const byPrompt = memo(() => {
    const sessionId = input.sessionId();
    if (!sessionId) return null;
    const known = new Set(records().map((record) => record.id));
    const pending = pendingContexts().filter((context) => context.sessionId === sessionId && !known.has(context.id));
    return records().length + pending.length > 0 ? contextsByPrompt(sessionId, [...records(), ...pending], prompts()) : null;
  });
  return (messageId) => byPrompt()?.get(messageId) ?? NONE;
}
