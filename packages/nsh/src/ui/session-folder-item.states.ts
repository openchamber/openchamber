import type { CollapsedActivityState } from "@/components/session/sidebar/sessions/collapsedActivityState";

export type SessionFolderItemState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  name: string;
  sessions: readonly string[];
  isCollapsed: boolean;
  depth?: number;
  projectLabel?: string;
  activity?: CollapsedActivityState;
  alwaysShowActions?: boolean;
  isDropTarget?: boolean;
  canExpand?: boolean;
  archivedBucket?: boolean;
  isRenaming?: boolean;
  withNewSession?: boolean;
};

export const sessionFolderItemStates: readonly SessionFolderItemState[] = [
  { id: "session-folder-item-collapsed", width: 280, direction: "ltr", name: "Design reviews", sessions: ["a", "b", "c"], isCollapsed: true, withNewSession: true },
  { id: "session-folder-item-expanded", width: 280, direction: "ltr", name: "Design reviews", sessions: ["Fix the header", "Tune the sidebar"], isCollapsed: false, withNewSession: true },
  { id: "session-folder-item-empty", width: 280, direction: "ltr", name: "Later", sessions: [], isCollapsed: false },
  { id: "session-folder-item-actions", width: 280, direction: "ltr", name: "Releases", sessions: ["a"], isCollapsed: true, alwaysShowActions: true, withNewSession: true, projectLabel: "openchamber" },
  { id: "session-folder-item-nested", width: 280, direction: "ltr", name: "Nested", sessions: ["a", "b"], isCollapsed: true, depth: 2 },
  { id: "session-folder-item-drop-target", width: 280, direction: "ltr", name: "Drop here", sessions: ["a"], isCollapsed: true, isDropTarget: true },
  { id: "session-folder-item-archived", width: 280, direction: "ltr", name: "Archived", sessions: ["a", "b"], isCollapsed: true, archivedBucket: true, alwaysShowActions: true, canExpand: false },
  { id: "session-folder-item-renaming", width: 280, direction: "ltr", name: "Design reviews", sessions: ["a"], isCollapsed: true, isRenaming: true },
  { id: "session-folder-item-long", width: 200, direction: "ltr", name: "A folder with a name far too long for the sidebar", sessions: ["a"], isCollapsed: true },
  { id: "session-folder-item-rtl", width: 280, direction: "rtl", name: "Design reviews", sessions: ["a", "b"], isCollapsed: false, alwaysShowActions: true, withNewSession: true },
];

export const sessionFolder = (state: SessionFolderItemState) => ({
  id: `folder-${state.id}`,
  name: state.name,
  sessionIds: [...state.sessions],
  createdAt: 0,
});
