import type { Accessor } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey, isSessionPinnedInMetadata } from "@/lib/sessionPins";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionPinnedStore } from "@/stores/useSessionPinnedStore";

import { memo, select } from "../../state/bind";

type SameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>) => boolean;

export function sidebarPinnedIds(sessions: Accessor<readonly Session[]>, same: SameSet): Accessor<Set<string>> {
  const stored = select(useSessionPinnedStore, (state) => state.ids);
  const active = select(useGlobalSessionsStore, (state) => state.activeSessions);
  const settledByStore = memo((): ReadonlySet<string> => new Set(active().map((session) => session.id)), same);
  return memo((): Set<string> => {
    const runtimeKey = getRuntimeKey();
    const ids = new Set(stored());
    for (const session of sessions()) {
      if (!session.directory || settledByStore().has(session.id) || !isSessionPinnedInMetadata(session)) continue;
      const key = getPinnedSessionKey(runtimeKey, session.directory, session.id);
      if (key) ids.add(key);
    }
    return ids;
  }, same);
}
