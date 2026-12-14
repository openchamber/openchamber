import type { SessionNode } from "@/components/session/sidebar/types";

export const SESSION_TREE = "session-tree-item";
export const DIRECTORY = "/fixture/tree";
export const CHILD_DIRECTORY = "/fixture/tree/child";
export const PARENT = "Release checklist";
export const CHILD = "Run the final checks";
const DATE = Date.UTC(2026, 0, 10, 12);

function node(id: string, title: string, directory: string): SessionNode {
  return {
    session: { id, title, directory, projectID: "tree-fixture", cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: DATE, updated: DATE } },
    children: [], worktree: null,
  };
}

export const child = node("ses_child", CHILD, CHILD_DIRECTORY);
child.session.parentID = "ses_parent";
export const workflowChild = node("ses_workflow", "Internal workflow agent", DIRECTORY);
workflowChild.session.parentID = "ses_parent";
workflowChild.session.metadata = { openchamber: { kind: "workflow-agent" } };
export const parent = { ...node("ses_parent", PARENT, DIRECTORY), children: [child, workflowChild] };
export const single = node("ses_single", "Shared title", DIRECTORY);
export const untitled = node("ses_untitled", "", DIRECTORY);
const archived = node("ses_archived", "Archived release", DIRECTORY);
archived.session.time.archived = DATE;

export type TreeState = {
  id: string;
  node: SessionNode;
  expanded?: boolean;
  omitChildren?: boolean;
  hideSubagents?: boolean;
  archived?: boolean;
  editing?: boolean;
  detailed?: boolean;
  duplicate?: boolean;
  mobile?: boolean;
  width?: number;
  locale?: "uk" | "ar";
};

export const treeStates: readonly TreeState[] = [
  { id: SESSION_TREE, node: parent },
  { id: `${SESSION_TREE}-expanded`, node: parent, expanded: true },
  { id: `${SESSION_TREE}-flat`, node: parent, expanded: true, omitChildren: true },
  { id: `${SESSION_TREE}-hidden-children`, node: parent, expanded: true, hideSubagents: true },
  { id: `${SESSION_TREE}-archived`, node: archived, archived: true },
  { id: `${SESSION_TREE}-editing`, node: parent, editing: true },
  { id: `${SESSION_TREE}-duplicate`, node: single, duplicate: true },
  { id: `${SESSION_TREE}-mobile`, node: parent, mobile: true, expanded: true },
  { id: `${SESSION_TREE}-narrow`, node: parent, detailed: true, width: 220 },
  { id: `${SESSION_TREE}-rtl`, node: parent, expanded: true, locale: "ar", width: 260 },
  { id: `${SESSION_TREE}-uk`, node: untitled, locale: "uk" },
];

export function treeState(id: string | null | undefined): TreeState {
  return treeStates.find((state) => state.id === id) ?? treeStates[0];
}
