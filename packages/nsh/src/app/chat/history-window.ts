import { untracked } from "nsh";
import { Data } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { projectMessages } from "@/lib/opencode/projection";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { streamReconnects } from "../../state/connection-bridge";
import { getRuntimeKey } from "../../state/runtime-switch";
import { KEPT_READS } from "../../stores/row-snapshot";

type MessagePage = Awaited<ReturnType<typeof opencodeClient.getSessionMessages>>;
type Window = { limit: number; startedAt: number; stamp: string | null; opening: Promise<MessagePage | null>; page: Promise<MessagePage> };

const WINDOW_LIMIT = 200;
const OPENING_LIMIT = 100;
const OPENING_MS = 2_000;

const windows = new Map<string, Window>();
const neighbours = new Map<string, { stamp: string; body: Promise<string | null> }>();
const readNeighbours = new Set<string>();
let pressed: { sessionId: string; stamp: string | null } | null = null;

const keyOf = (sessionId: string, directory: string | null | undefined) => JSON.stringify([getRuntimeKey(), directory ?? null, sessionId]);

export function sessionStamp(sessionId: string): string | null {
  const row = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (!row) return null;
  return JSON.stringify([getRuntimeKey(), untracked(streamReconnects), row.time.updated, row.time.idle ?? null, row.revert?.messageID ?? null]);
}

export function forgetHistoryWindow(sessionId: string, directory: string | null | undefined): void {
  windows.delete(keyOf(sessionId, directory));
  neighbours.delete(sessionId);
  if (pressed?.sessionId === sessionId) pressed = null;
}

export function noteHistoryPress(sessionId: string): void {
  const stamp = sessionStamp(sessionId);
  if (neighbours.get(sessionId)?.stamp !== stamp) {
    neighbours.delete(sessionId);
    Data.forgetHistoryPage(sessionId);
  }
  pressed = { sessionId, stamp };
}

export const neighbourWasRead = (sessionId: string): boolean => readNeighbours.has(keyOf(sessionId, null));

export async function readNeighbourAhead(sessionId: string, read: () => Promise<void> | undefined): Promise<void> {
  const key = keyOf(sessionId, null);
  await readNeighbourPage(sessionId, read);
  readNeighbours.delete(key);
  readNeighbours.add(key);
  for (const oldest of readNeighbours) if (readNeighbours.size > KEPT_READS) readNeighbours.delete(oldest);
}

async function readNeighbourPage(sessionId: string, read: () => Promise<void> | undefined): Promise<void> {
  if (useGlobalSessionsStore.getState().entityById.get(sessionId)?.revert) return;
  const stamp = sessionStamp(sessionId);
  if (stamp === null || pressed?.sessionId === sessionId || neighbours.get(sessionId)?.stamp === stamp) return read();
  Data.forgetHistoryPage(sessionId);
  const reading = read();
  const body = Data.takeHistoryPage(sessionId).then((page) => {
    if (page === null && neighbours.get(sessionId)?.body === body) neighbours.delete(sessionId);
    return page;
  });
  neighbours.delete(sessionId);
  neighbours.set(sessionId, { stamp, body });
  for (const oldest of neighbours.keys()) if (neighbours.size > KEPT_READS) neighbours.delete(oldest);
  await reading;
}

async function pageOfOpening(sessionId: string): Promise<MessagePage | null> {
  const running = useGlobalSessionStatusStore.getState().activeSessionIds.has(sessionId);
  const neighbour = running ? undefined : neighbours.get(sessionId);
  neighbours.delete(sessionId);
  const byPress = pressed?.sessionId === sessionId ? pressed : null;
  if (byPress) pressed = null;
  const stamp = byPress ? byPress.stamp : neighbour?.stamp ?? null;
  if (stamp === null || stamp !== sessionStamp(sessionId)) return null;
  const body = (neighbour?.stamp === stamp ? await neighbour.body : null) ?? (byPress ? await Data.takeHistoryPage(sessionId) : null);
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
