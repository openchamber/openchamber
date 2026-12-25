import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";

import { isSubagentSession, isWorkflowAgentSession } from "./session-lineage";

export const ARCHIVED_FOLDER_SCOPE = "__archived__";
export const NO_IDS: ReadonlySet<string> = new Set();
export const NO_UNRESOLVED: ReadonlySet<string> = new Set();
export const sameRuns = (left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>): boolean => (
  left.size === right.size && [...left].every(([id, key]) => right.get(id) === key)
);
export const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean => (
  left.size === right.size && [...left].every((value) => right.has(value))
);
export const isGroupWork = (group: SessionGroup): boolean => (
  !group.isMain && group.isArchivedBucket !== true && (Boolean(group.space) || Boolean(group.machine) || group.worktree !== null)
);
const isListedChildSession = (session: Session, showSubagentSessions: boolean): boolean => (
  !isWorkflowAgentSession(session) && (showSubagentSessions || !isSubagentSession(session))
);
export const listedChildren = (node: SessionNode, showSubagentSessions: boolean): readonly SessionNode[] => (
  node.children.some((child) => !isListedChildSession(child.session, showSubagentSessions))
    ? node.children.filter((child) => isListedChildSession(child.session, showSubagentSessions))
    : node.children
);
