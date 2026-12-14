import type { SessionSwitcherStatus } from "../../ui/session-switcher-dropdown";
import type { SwitcherRowState } from "../../ui/mobile-session-switcher";
import type { Session } from "@/lib/opencode/model";
import { normalizePath } from "@/lib/pathNormalization";

import { staleBusySessions } from "../../state/sync-bridge";
import type { SidebarNative } from "../sidebar/native-source";
import { isSessionMarkedUnread, isSessionUnread } from "./switcher-items";

export type SwitcherNative = Pick<SidebarNative, "sessions" | "git">;

export type LiveTurns = { busy: ReadonlySet<string>; parentById: ReadonlyMap<string, string> };

export const NO_TURNS: LiveTurns = { busy: new Set(), parentById: new Map() };

export function liveTurns(native: SwitcherNative | null, sessions: readonly Session[]): LiveTurns {
  if (!native) return NO_TURNS;
  const busy = new Set<string>();
  const parentById = new Map<string, string>();
  // A busy flag the server's active sessions contradict stays idle, as in React (state/sync-bridge.ts).
  const stale = staleBusySessions();
  for (const session of sessions) if (session.parentID) parentById.set(session.id, session.parentID);
  for (const entry of native.sessions().entries) {
    for (const row of entry.items) {
      if (row.busy && !stale.has(row.id)) busy.add(row.id);
      if (row.parentId && !parentById.has(row.id)) parentById.set(row.id, row.parentId);
    }
  }
  return { busy, parentById };
}

export function liveBranches(native: SwitcherNative | null): ReadonlyMap<string, string | null> {
  const branches = new Map<string, string | null>();
  for (const entry of native?.git().entries ?? []) {
    const directory = normalizePath(entry.directory);
    if (directory) branches.set(directory, entry.branch || null);
  }
  return branches;
}

function withWorkingDescendant(turns: LiveTurns): ReadonlySet<string> {
  const ancestors = new Set<string>();
  for (const id of turns.busy) {
    let parent = turns.parentById.get(id);
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = turns.parentById.get(parent);
    }
  }
  return ancestors;
}

export function turnActivity(turns: LiveTurns): (sessionId: string) => SessionSwitcherStatus["activity"] {
  const descendants = withWorkingDescendant(turns);
  return (sessionId) => (turns.busy.has(sessionId) ? "running" : descendants.has(sessionId) ? "subagent" : null);
}

export function switcherStatusById(sessions: readonly Session[], turns: LiveTurns): Map<string, SessionSwitcherStatus> {
  const activityOf = turnActivity(turns);
  return new Map(sessions.map((session) => [session.id, {
    activity: activityOf(session.id),
    unread: isSessionUnread(session),
    markedUnread: isSessionMarkedUnread(session),
  }]));
}

export function mobileRowState(status: SessionSwitcherStatus | undefined): SwitcherRowState {
  return {
    unread: status?.unread === true,
    markedUnread: status?.markedUnread === true,
    turnActivity: status?.activity ?? null,
    hasActivityDuration: false,
  };
}
