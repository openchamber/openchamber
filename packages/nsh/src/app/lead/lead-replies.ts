import { effect, signal } from "nsh";
import type { Accessor } from "nsh";

import { readLeadReplies } from "@/components/chat/column/leadReplies";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message } from "@/lib/opencode/model";
import type { getLeadDigest } from "@/lib/sessionLead";

import { memo } from "../../state/bind";
import { getRuntimeKey } from "../../state/runtime-switch";

export type LeadDigest = NonNullable<ReturnType<typeof getLeadDigest>>;
export type LeadReplies = ReturnType<typeof readLeadReplies>;

export const NO_LEAD_REPLIES: LeadReplies = readLeadReplies([], Number.POSITIVE_INFINITY);

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;
const PROMPTS = 20;

async function readMessages(sessionId: string, directory: string, since: number): Promise<Message[]> {
  const client = opencodeClient.getScopedSdkClient(directory);
  const found: Message[] = [];
  let promptCursor: string | undefined;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const prompts = await client.message.list(promptCursor
      ? { sessionID: sessionId, cursor: promptCursor }
      : { sessionID: sessionId, type: "user", order: "desc", limit: PROMPTS });
    for (const message of prompts.data) {
      if (message.type === "user") found.push({ id: message.id, role: "user", sessionID: sessionId, time: { created: message.time.created }, metadata: message.metadata });
    }
    const next = prompts.cursor.next;
    if (!next || next === promptCursor || prompts.data.length === 0 || readLeadReplies(found, since).lastOwnAt !== null) break;
    promptCursor = next;
  }
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const page = await client.message.list(cursor
      ? { sessionID: sessionId, cursor }
      : { sessionID: sessionId, type: "synthetic", order: "desc", limit: PAGE_LIMIT });
    let older = false;
    for (const message of page.data) {
      if (message.type !== "synthetic") continue;
      if (message.time.created < since) older = true;
      else found.push({ id: message.id, role: "synthetic", sessionID: sessionId, time: { created: message.time.created }, text: message.text, metadata: message.metadata });
    }
    const next = page.cursor.next;
    if (older || !next || seen.has(next) || page.data.length === 0) break;
    seen.add(next);
    cursor = next;
  }
  return found.sort((left, right) => left.time.created - right.time.created);
}

const RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

const reading = new Map<string, Promise<LeadReplies>>();
const known = new Map<string, LeadReplies>();

function read(sessionId: string, directory: string, digest: LeadDigest, revision: string): Promise<LeadReplies> {
  const key = JSON.stringify([getRuntimeKey(), sessionId, directory, revision]);
  const running = reading.get(key);
  if (running) return running;
  const since = Math.min(digest.updatedAt, ...digest.questions.map((question) => question.at));
  const started = readMessages(sessionId, directory, since)
    .then((messages) => readLeadReplies(messages, digest.updatedAt))
    .finally(() => reading.delete(key));
  reading.set(key, started);
  return started;
}

export function leadReplies(input: {
  sessionId: string;
  directory: string;
  digest: Accessor<LeadDigest | null>;
  revision: Accessor<string>;
  active: Accessor<boolean>;
}) {
  const lead = JSON.stringify([getRuntimeKey(), input.sessionId, input.directory]);
  const latest = signal<LeadReplies | null>(known.get(lead) ?? null);
  const attempt = signal(0);
  const needs = memo(() => {
    const digest = input.digest();
    return input.active() && digest && digest.questions.length + digest.suggestions.length + digest.news.length > 0 ? digest : null;
  });
  effect(() => {
    const digest = needs();
    if (!digest) return;
    let current = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const failures = attempt();
    void read(input.sessionId, input.directory, digest, `${digest.updatedAt}:${input.revision()}`).then(
      (next) => {
        known.set(lead, next);
        if (current) latest.set(next);
      },
      (error: Error) => {
        console.warn("[lead] failed to read the answers to the digest:", error);
        if (current) retry = setTimeout(() => attempt.set(failures + 1), Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** failures));
      },
    );
    return () => {
      current = false;
      clearTimeout(retry);
    };
  });
  return { replies: () => latest() ?? NO_LEAD_REPLIES, repliesKnown: () => latest() !== null };
}
