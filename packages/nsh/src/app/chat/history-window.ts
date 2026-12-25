import { untracked } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { streamReconnects } from "../../state/connection-bridge";
import { getRuntimeKey } from "../../state/runtime-switch";
import { KEPT_READS } from "../../stores/row-snapshot";

type MessagePage = Awaited<ReturnType<typeof opencodeClient.getSessionMessages>>;
type Window = { limit: number; startedAt: number; stamp: string | null; page: Promise<MessagePage> };

const WINDOW_LIMIT = 200;
const OPENING_MS = 2_000;

const windows = new Map<string, Window>();

const keyOf = (sessionId: string, directory: string | null | undefined) => JSON.stringify([getRuntimeKey(), directory ?? null, sessionId]);

export function sessionStamp(sessionId: string): string | null {
  const row = useGlobalSessionsStore.getState().entityById.get(sessionId);
  if (!row) return null;
  return JSON.stringify([getRuntimeKey(), untracked(streamReconnects), row.time.updated, row.time.idle ?? null, row.revert?.messageID ?? null]);
}

export function forgetHistoryWindow(sessionId: string, directory: string | null | undefined): void {
  windows.delete(keyOf(sessionId, directory));
}

export function readHistoryWindow(sessionId: string, directory: string | null | undefined, limit = WINDOW_LIMIT): Promise<MessagePage> {
  const key = keyOf(sessionId, directory);
  const known = windows.get(key);
  const stamp = sessionStamp(sessionId);
  if (known && known.limit >= limit && (Date.now() - known.startedAt < OPENING_MS || (stamp !== null && known.stamp === stamp))) return known.page;
  const size = Math.max(limit, WINDOW_LIMIT);
  const page = opencodeClient.getSessionMessages(sessionId, { limit: size, order: "desc", partShells: true }, directory);
  const window = { limit: size, startedAt: Date.now(), stamp, page };
  const forget = () => {
    if (windows.get(key) === window) windows.delete(key);
  };
  windows.delete(key);
  windows.set(key, window);
  for (const oldest of windows.keys()) if (windows.size > KEPT_READS) windows.delete(oldest);
  page.then(() => {
    if (stamp === null) setTimeout(forget, OPENING_MS);
  }, forget);
  return page;
}
