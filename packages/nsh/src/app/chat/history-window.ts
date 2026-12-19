import { opencodeClient } from "@/lib/opencode/client";

import { getRuntimeKey } from "../../state/runtime-switch";

type MessagePage = Awaited<ReturnType<typeof opencodeClient.getSessionMessages>>;
type Window = { limit: number; startedAt: number; page: Promise<MessagePage> };

const WINDOW_LIMIT = 200;
const OPENING_MS = 2_000;

const windows = new Map<string, Window>();

const keyOf = (sessionId: string, directory: string | null | undefined) => JSON.stringify([getRuntimeKey(), directory ?? null, sessionId]);

export function forgetHistoryWindow(sessionId: string, directory: string | null | undefined): void {
  windows.delete(keyOf(sessionId, directory));
}

export function readHistoryWindow(sessionId: string, directory: string | null | undefined, limit = WINDOW_LIMIT): Promise<MessagePage> {
  const key = keyOf(sessionId, directory);
  const known = windows.get(key);
  if (known && known.limit >= limit && Date.now() - known.startedAt < OPENING_MS) return known.page;
  const size = Math.max(limit, WINDOW_LIMIT);
  const page = opencodeClient.getSessionMessages(sessionId, { limit: size, order: "desc", partShells: true }, directory);
  const window = { limit: size, startedAt: Date.now(), page };
  const forget = () => {
    if (windows.get(key) === window) windows.delete(key);
  };
  windows.set(key, window);
  page.then(() => setTimeout(forget, OPENING_MS), forget);
  return page;
}
