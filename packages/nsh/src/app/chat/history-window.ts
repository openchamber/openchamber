import { untracked } from "nsh";
import { Data } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { projectMessages } from "@/lib/opencode/projection";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { streamReconnects } from "../../state/connection-bridge";
import { getRuntimeKey } from "../../state/runtime-switch";
import { KEPT_READS } from "../../stores/row-snapshot";

type MessagePage = Awaited<ReturnType<typeof opencodeClient.getSessionMessages>>;
type Window = { limit: number; startedAt: number; stamp: string | null; opening: Promise<MessagePage | null>; page: Promise<MessagePage> };

const WINDOW_LIMIT = 200;
const OPENING_LIMIT = 100;
const OPENING_MS = 2_000;

const windows = new Map<string, Window>();
let pressed: { sessionId: string; stamp: string | null } | null = null;

const keyOf = (sessionId: string, directory: string | null | undefined) => JSON.stringify([getRuntimeKey(), directory ?? null, sessionId]);

export function sessionStamp(sessionId: string): string | null {
  const row = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (!row) return null;
  return JSON.stringify([getRuntimeKey(), untracked(streamReconnects), row.time.updated, row.time.idle ?? null, row.revert?.messageID ?? null]);
}

export function forgetHistoryWindow(sessionId: string, directory: string | null | undefined): void {
  windows.delete(keyOf(sessionId, directory));
  if (pressed?.sessionId === sessionId) pressed = null;
}

export function noteHistoryPress(sessionId: string): void {
  Data.forgetHistoryPage(sessionId);
  pressed = { sessionId, stamp: sessionStamp(sessionId) };
}

async function pageOfOpening(sessionId: string): Promise<MessagePage | null> {
  if (pressed?.sessionId !== sessionId) return null;
  const { stamp } = pressed;
  pressed = null;
  if (stamp === null || stamp !== sessionStamp(sessionId)) return null;
  const body = await Data.takeHistoryPage(sessionId);
  if (!body || stamp !== sessionStamp(sessionId)) return null;
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const answer: { data: Parameters<typeof projectMessages>[0]; cursor: { next?: string | null } } = JSON.parse(body);
  const items = projectMessages(answer.data, sessionId).map(({ message, parts }) => ({ info: message, parts }));
  return { items, cursor: answer.data.length < OPENING_LIMIT || !answer.cursor.next ? {} : { next: answer.cursor.next } };
}

export function readHistoryWindow(sessionId: string, directory: string | null | undefined, limit = WINDOW_LIMIT): Promise<MessagePage> {
  const key = keyOf(sessionId, directory);
  const known = windows.get(key);
  const stamp = sessionStamp(sessionId);
  if (known && known.limit >= limit && (Date.now() - known.startedAt < OPENING_MS || (stamp !== null && known.stamp === stamp))) return known.page;
  const size = Math.max(limit, WINDOW_LIMIT);
  const readPage = () => opencodeClient.getSessionMessages(sessionId, { limit: size, order: "desc", partShells: true }, directory);
  const opening = pageOfOpening(sessionId).catch(() => null);
  const page = opening.then((read) => (read && !read.cursor.next ? read : readPage()));
  const window: Window = { limit: size, startedAt: Date.now(), stamp, opening, page };
  const forget = () => {
    if (windows.get(key) === window) windows.delete(key);
  };
  windows.delete(key);
  windows.set(key, window);
  for (const oldest of windows.keys()) if (windows.size > KEPT_READS) windows.delete(oldest);
  page.then(() => {
    window.opening = Promise.resolve(null);
    if (stamp === null) setTimeout(forget, OPENING_MS);
  }, forget);
  return page;
}

export async function readOpeningPage(sessionId: string, directory: string | null | undefined): Promise<MessagePage | null> {
  const page = await windows.get(keyOf(sessionId, directory))?.opening;
  return page?.cursor.next ? page : null;
}
