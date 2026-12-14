import type { SessionNode } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";

import type { SessionSidebarFolderItemProps } from "./session-sidebar-folder-item";

export const sessionSidebarFolderItemUnit = "session-sidebar-folder-item";

type FixtureProps = Pick<SessionSidebarFolderItemProps,
  "isCollapsed" | "archivedBucket" | "renderBody" | "canExpand" | "hideActions"
  | "mobileVariant" | "alwaysShowActions" | "isRenaming" | "renameDraft" | "isDropTarget" | "depth"
  | "memberCount" | "projectLabel">;

export type SessionSidebarFolderItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  name: string;
  props: FixtureProps;
  collapsedActivityState?: SessionSidebarFolderItemProps["collapsedActivityState"];
  activity?: "child-busy" | "child-finished" | "parent-unread" | "parent-failed" | "child-permission" | "child-form";
  body?: "session" | "subfolder" | "both";
  newSession?: boolean;
};

export const folderActivitySteps = [
  { activity: "child-busy", collapsedActivityState: "active" },
  { activity: "child-finished", collapsedActivityState: null },
  { activity: "parent-unread", collapsedActivityState: "unread" },
] as const;

function state(
  name: string,
  props: Partial<FixtureProps> = {},
  options: Partial<Omit<SessionSidebarFolderItemState, "id" | "props">> = {},
): SessionSidebarFolderItemState {
  return {
    id: `${sessionSidebarFolderItemUnit}-${name}`,
    width: 320,
    direction: "ltr",
    name: "Folder",
    props: { isCollapsed: true, ...props },
    ...options,
  };
}

export const sessionSidebarFolderItemStates: readonly SessionSidebarFolderItemState[] = [
  state("base", {}, { body: "session", newSession: true }),
  state("active", { renderBody: false }, folderActivitySteps[0]),
  state("child-finished", { renderBody: false }, { activity: "child-finished" }),
  state("unread", { renderBody: false }, { activity: "parent-unread", collapsedActivityState: "unread" }),
  state("failed", {}, { activity: "parent-failed", collapsedActivityState: "failed" }),
  state("permission", {}, { activity: "child-permission", collapsedActivityState: "permission" }),
  state("form", {}, { activity: "child-form", collapsedActivityState: "form" }),
  state("expanded", { isCollapsed: false, renderBody: false }, { activity: "parent-unread", body: "session", collapsedActivityState: "unread" }),
  state("archived", { archivedBucket: true, hideActions: true, alwaysShowActions: true }, { activity: "parent-unread", newSession: true, collapsedActivityState: "unread" }),
  state("nonexpandable", { canExpand: false, hideActions: true }),
  state("empty", { isCollapsed: false }),
  state("session", { isCollapsed: false, memberCount: 1 }, { body: "session" }),
  state("subfolder", { isCollapsed: false }, { body: "subfolder" }),
  state("drop-target", { isCollapsed: false, depth: 2, isDropTarget: true, projectLabel: "OpenChamber" }, { body: "both" }),
  state("narrow", { mobileVariant: true, memberCount: 24, projectLabel: "OpenChamber" }, {
    width: 160, name: "Plans and upcoming changes for the next release", newSession: true,
  }),
  state("rtl", { isCollapsed: false, depth: 1, hideActions: true }, { direction: "rtl", name: "مشاريع قيد المراجعة والتحديث" }),
  state("renaming", { isRenaming: true, renameDraft: "Release notes" }),
  state("rename-empty", { isRenaming: true }),
];

export function sessionSidebarFolderFixtureData(state: SessionSidebarFolderItemState) {
  const parentId = `${state.id}-parent`;
  const childId = `${state.id}-child`;
  const session = (id: string, parentID?: string): Session => ({
    id, parentID, title: id, directory: "/repo", projectID: "project", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  });
  const parent = session(parentId);
  const child = session(childId, parentId);
  const nodes: SessionNode[] = [{ session: parent, worktree: null, children: [{ session: child, worktree: null, children: [] }] }];
  return {
    parent,
    child,
    activityNodes: state.activity ? nodes : [],
    sessions: state.body === "session" || state.body === "both" ? nodes : [],
    folder: { id: state.id, name: state.name, createdAt: 1, sessionIds: state.activity || state.body === "session" || state.body === "both" ? [parentId] : [] },
  };
}
