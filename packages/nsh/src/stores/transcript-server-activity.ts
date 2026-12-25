import { signal, untracked, type Accessor } from "nsh";
import type { SessionShell } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";

import type { Row } from "../chat/rows";
import { showRunningSubagents } from "../state/session-events-bridge";

export function createServerActivity({ session, rows }: { session: Accessor<SessionShell | null>; rows: Accessor<readonly Row[]> }) {
  // React's directory bootstrap reads the server's active sessions and treats every other session as
  // idle (sync/session-actions.ts, sync/materialization.ts): a native row's busy comes from the session's
  // busy/idle times, which stay set for a turn the server no longer runs. A turn that is not running there
  // has ended, so its unfinished tool calls are interrupted, not waiting.
  const active = signal<boolean | null>(null);
  const unclaimed = new Set<string>();
  let runningChildren: string[] = [];
  let activeRead = 0;
  const read = () => {
    const shell = session();
    if (!shell) return;
    const read = ++activeRead;
    void opencodeClient.getActiveSessionStatuses(shell.directory).then((statuses) => {
      if (read !== activeRead) return;
      unclaimed.clear();
      for (const id of Object.keys(statuses ?? {})) if (id !== shell.id) unclaimed.add(id);
      active.set(statuses ? shell.id in statuses : null);
      claimChildren(untracked(rows));
      showClaimed();
    }, () => {});
  };
  const ask = () => {
    if (untracked(active) === false) active.set(null);
    read();
  };
  const readAfresh = () => {
    active.set(null);
    unclaimed.clear();
    read();
  };

  const claimChildren = (built: readonly Row[]) => {
    if (unclaimed.size === 0) return;
    for (const row of built) {
      if (row.kind === "tool" && row.subagent && !row.subagent.label && unclaimed.delete(row.subagent.childId)) runningChildren.push(row.subagent.childId);
    }
  };
  const showClaimed = () => {
    if (runningChildren.length === 0) return;
    const children = runningChildren;
    runningChildren = [];
    showRunningSubagents(untracked(session)?.directory ?? "", children);
  };

  return { active, read, ask, readAfresh, claimChildren, showClaimed };
}
