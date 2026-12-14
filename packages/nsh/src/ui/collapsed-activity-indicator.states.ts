import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";
import type { SessionNode } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";

export type CollapsedActivityIndicatorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  state: Exclude<CollapsedActivityState, null>;
};

export const collapsedActivityIndicatorStates: readonly CollapsedActivityIndicatorState[] = [
  { id: "collapsed-activity-indicator-permission", width: 120, direction: "ltr", state: "permission" },
  { id: "collapsed-activity-indicator-form", width: 120, direction: "ltr", state: "form" },
  { id: "collapsed-activity-indicator-failed", width: 120, direction: "ltr", state: "failed" },
  { id: "collapsed-activity-indicator-active", width: 120, direction: "ltr", state: "active" },
  { id: "collapsed-activity-indicator-unread", width: 120, direction: "ltr", state: "unread" },
  { id: "collapsed-activity-indicator-rtl", width: 120, direction: "rtl", state: "permission" },
];

export const COLLAPSED_ACTIVITY_DIRECTORY = "/workspace";

const session = (id: string, parentID?: string): Session => ({
  id,
  parentID,
  title: id,
  directory: COLLAPSED_ACTIVITY_DIRECTORY,
  projectID: "project",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

const node = (id: string, children: SessionNode[] = []): SessionNode => ({ session: session(id), children, worktree: null });

export type CollapsedSessionActivitySeed = "busy" | "unread" | "permission" | "form";

export type CollapsedSessionActivityState = {
  id: string;
  nodes: SessionNode[];
  blockingSessionIds?: string[];
  seedSessionId: string;
  seed: CollapsedSessionActivitySeed;
  resolved: Exclude<CollapsedActivityState, null>;
};

export const collapsedSessionActivityStates: readonly CollapsedSessionActivityState[] = [
  { id: "collapsed-activity-indicator-session-active", nodes: [node("cai-parent", [{ ...node("cai-busy-child"), session: session("cai-busy-child", "cai-parent") }])], seedSessionId: "cai-busy-child", seed: "busy", resolved: "active" },
  { id: "collapsed-activity-indicator-session-unread", nodes: [node("cai-unread")], seedSessionId: "cai-unread", seed: "unread", resolved: "unread" },
  { id: "collapsed-activity-indicator-session-permission", nodes: [node("cai-lane")], blockingSessionIds: ["cai-lane", "cai-lane-subagent"], seedSessionId: "cai-lane-subagent", seed: "permission", resolved: "permission" },
  { id: "collapsed-activity-indicator-session-form", nodes: [node("cai-form")], seedSessionId: "cai-form", seed: "form", resolved: "form" },
];
