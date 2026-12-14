import type { SessionNode } from "@/components/session/sidebar/types";
import type { SessionNodeItemProps } from "@/components/session/sidebar/sessions/sessionNodeItemProps";

const noop = () => {};
export const rowDirectory = "/fixture/project";
export const childDirectory = "/fixture/checks";
export const fixtureNode = (id: string, title: string, directory = rowDirectory): SessionNode => ({
  session: { id, title, directory, projectID: "fixture", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 } },
  children: [],
  worktree: null,
});

export const sessionNodeItemStates = [
  { id: "plain", title: "Ship the release" },
  { id: "parent", title: "Release parent", parent: true },
  { id: "detailed", title: "Detailed parent", parent: true, detailed: true, open: true },
  { id: "waiting", title: "Waiting parent", parent: true, waiting: true },
  { id: "rename", title: "Edit this title", editing: true },
  { id: "archived", title: "Archived session", archived: true },
  { id: "failed", title: "Failed session", failed: true },
  { id: "empty", title: "" },
  { id: "machine", title: "Machine parent", parent: true, machine: true },
  { id: "machine-detailed", title: "Detailed machine parent", parent: true, machine: true, detailed: true },
  { id: "rtl", title: "Перевірка стану сесії with a long title that clips on a narrow row", rtl: true },
] as const;

export type RowState = typeof sessionNodeItemStates[number];
export const rowID = (state: RowState) => `session-node-item-${state.id}`;
export const rowWidth = (state: RowState) => "rtl" in state ? 180 : 340;
export const rowContext = (state: RowState) => "machine" in state || "waiting" in state
  ? ("detailed" in state ? "timeline-mixed" : "mixed-compact") : "project";
export const fixtureExpansionKey = (state: RowState) => `${rowContext(state)}:${"archived" in state ? "archived" : "active"}:${state.id}`;

export function fixtureRowProps(state: RowState): Omit<SessionNodeItemProps, "children"> {
  const node = fixtureNode(state.id, state.title);
  if ("parent" in state) {
    const child = fixtureNode(`${state.id}-child`, "Run the checks", childDirectory);
    child.session.parentID = state.id;
    node.children.push(child);
  }
  if ("failed" in state) node.session.outcome = "failed";
  return {
    node, groupDirectory: rowDirectory, projectId: "fixture", ownsWork: false,
    renderContext: rowContext(state), detailed: "detailed" in state,
    archivedBucket: "archived" in state, mobileVariant: false, alwaysShowActions: false,
    secondaryMeta: "machine" in state ? { place: "machine", machineName: "Fixture runner", projectLabel: "Fixture", branchLabel: "runner-branch" } : undefined,
    pinnedSessionIds: new Set(), expandedParents: new Set(),
    editingId: null, editingRowKey: null, editTitle: state.title,
    setEditingId: noop, setEditingRowKey: noop, setEditTitle: noop,
    handleSaveEdit: noop, handleCancelEdit: noop, toggleParent: noop,
    handleSessionSelect: noop, handleSessionDoubleClick: noop, setOpenSidebarMenuKey: noop,
    openSidebarMenuKey: null, menuOpenSessionId: null, subtreeContainsEditing: new Set(),
    nodeStructureKey: state.id, rowKey: state.id, createFolderAndStartRename: () => null,
    handleDeleteSession: noop, handleRestoreSession: noop, startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
  };
}
