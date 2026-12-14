import type { Session } from "@/lib/opencode/model";
import { closesWorkOnPin, withSessionPinChange } from "@/lib/pinnedInWork";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey } from "@/lib/sessionPins";
import { forgetLegacyPins, setPendingPin } from "@/stores/useSessionPinnedStore";

import { getGlobalSessionSnapshot, isStaleRuntime, patchSessionMetadata } from "./session-metadata";

// packages/ui's sync/session-pins setSessionPinList and the setSessionPinned it
// writes through, over ./session-metadata instead of sync/session-actions (hot).

type PinTarget = { directory: string; sessionId: string };

const pinQueues = new Map<string, { tail: Promise<void>; count: number }>();

export async function setSessionPinned(
  sessionId: string,
  directory: string | null | undefined,
  pinned: boolean,
  list: string | null = null,
): Promise<Session | null> {
  const runtimeKeyAtClick = getRuntimeKey();
  try {
    const closesWork = pinned && await closesWorkOnPin(getGlobalSessionSnapshot(sessionId));
    if (isStaleRuntime(runtimeKeyAtClick)) return null;
    return await patchSessionMetadata(sessionId, directory, (metadata) =>
      withSessionPinChange(metadata, { pinned, list, closesWork, now: Date.now() }), runtimeKeyAtClick);
  } catch (error) {
    if (isStaleRuntime(runtimeKeyAtClick)) return null;
    throw error;
  }
}

export function setSessionPinList(target: PinTarget, pinned: boolean, list: string | null): Promise<void> {
  const key = getPinnedSessionKey(getRuntimeKey(), target.directory, target.sessionId);
  if (!key) return Promise.resolve();
  return writeSessionPin(key, target, pinned, list);
}

function writeSessionPin(key: string, target: PinTarget, pinned: boolean, list: string | null): Promise<void> {
  setPendingPin(key, pinned);

  const queue = pinQueues.get(key) ?? { tail: Promise.resolve(), count: 0 };
  queue.count += 1;
  pinQueues.set(key, queue);
  const run = queue.tail.then(async () => {
    try {
      await setSessionPinned(target.sessionId, target.directory, pinned, list);
      if (!pinned) forgetLegacyPins([key]);
    } finally {
      queue.count -= 1;
      if (queue.count === 0) {
        pinQueues.delete(key);
        setPendingPin(key, null);
      }
    }
  });
  queue.tail = run.catch(() => undefined);
  return run;
}
