import React from "react";

import { readMultiRunIdentityWith } from "@/lib/multirun/runs";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";
import { memoizeSessionListProjection } from "@/stores/sessionListProjection";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

// packages/ui's lib/multirun/useMultiRuns useMultiRunMemberIds. It reads only
// the global session list; its module also imports sync/session-event-router
// and sync/sync-context for the other hooks there, the per-event sync layer NSH
// runs in Rust (shared-modules.json "hot").

const resolveLegacyScope = (session: Session): string | null => normalizePath(
  useSessionUIStore.getState().getWorktreeMetadata(session.id)?.projectDirectory ?? session.directory,
);

const isActiveRoot = (session: Session): boolean => !session.time?.archived && !session.parentID;

export function useMultiRunMemberIds(sessionId: string | null): readonly string[] {
  const selectMembers = React.useMemo(() => {
    const members = memoizeSessionListProjection((
      sessions: Session[],
      key: string,
      _worktrees: ReturnType<typeof useSessionUIStore.getState>["worktreeMetadata"],
    ) => {
      const ids = sessions
        .filter((session) => isActiveRoot(session) && readMultiRunIdentityWith(session, resolveLegacyScope)?.key === key)
        .map((session) => session.id);
      return ids.length >= 2 ? ids.join("\n") : "";
    });
    return (state: ReturnType<typeof useGlobalSessionsStore.getState>): string => {
      if (!sessionId) return "";
      const own = state.entityById.get(sessionId);
      const key = own && isActiveRoot(own) ? readMultiRunIdentityWith(own, resolveLegacyScope)?.key : undefined;
      if (!key) return "";
      return members(state.activeSessions, key, useSessionUIStore.getState().worktreeMetadata);
    };
  }, [sessionId]);
  const joined = useGlobalSessionsStore(selectMembers);
  return React.useMemo(() => (joined ? joined.split("\n") : []), [joined]);
}
