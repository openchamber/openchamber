import type { Session } from "@/lib/opencode/model";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionNode } from "@/components/session/sidebar/types";
import { setSidebarRetainedSessionIds } from "@/lib/sidebarRetainedSessions";
import { isSessionInWork } from "@/lib/sessionWorkMetadata";
import { isNativeSubagentSession } from "./nativeSidebarLists";

const isListedChildSession = (session: Session, showSubagentSessions: boolean): boolean => (
  showSubagentSessions || !isNativeSubagentSession(session)
);

const listedChildren = (node: SessionNode, showSubagentSessions: boolean): readonly SessionNode[] => (
  node.children.some((child) => !isListedChildSession(child.session, showSubagentSessions))
    ? node.children.filter((child) => isListedChildSession(child.session, showSubagentSessions))
    : node.children
);

const withFirstChild = (node: SessionNode, showSubagentSessions: boolean): readonly string[] => {
  const child = listedChildren(node, showSubagentSessions)[0];
  return child ? [node.session.id, child.session.id] : [node.session.id];
};

const COLLAPSED_SECTION_MEMBERS = 10;

type RetainOptions = { temporary?: boolean; showSubagentSessions?: boolean; liveSectionKeys?: ReadonlySet<string> };

const rowSessionIds = (row: SessionSidebarRow, showSubagentSessions: boolean): readonly string[] => {
  switch (row.kind) {
    case "session": return withFirstChild(row.node, showSubagentSessions);
    case "run": return row.laneNodes.map((node) => node.session.id);
    case "folder-header": return row.nodes.map((node) => node.session.id);
    case "group-header": return row.allSessions.slice(0, 1).map((session) => session.id);
    case "show-control": return row.more ? row.hiddenNodes.slice(0, 1).map((node) => node.session.id) : [];
    default: return [];
  }
};

const collapsedSectionKey = (row: SessionSidebarRow): string | null => {
  if (row.kind === "activity-header") return row.collapsed ? row.activityKey : null;
  if (row.kind === "caption") return row.collapsed && row.caption !== "projects" ? row.caption : null;
  return null;
};

const collapsedSectionMembers = (row: SessionSidebarRow, liveSectionKeys: ReadonlySet<string>): readonly string[] => {
  const key = collapsedSectionKey(row);
  if (!key || liveSectionKeys.has(key) || (row.kind !== "activity-header" && row.kind !== "caption")) return [];
  const nodes = row.collapsedNodes ?? [];
  const qualifying = nodes.filter((node) => isSessionInWork(node.session));
  return [...new Set([...qualifying, ...nodes].map((node) => node.session.id))].slice(0, COLLAPSED_SECTION_MEMBERS);
};

const sidebarRowSessionIds = (model: SessionSidebarRowModel, showSubagentSessions: boolean, liveSectionKeys: ReadonlySet<string>): string[] => [...new Set(
  model.rows.flatMap((row) => [...rowSessionIds(row, showSubagentSessions), ...collapsedSectionMembers(row, liveSectionKeys)]),
)];

export const retainSidebarRows = (model: SessionSidebarRowModel, options: RetainOptions = {}): SessionSidebarRowModel => {
  if (model.search || options.temporary) return model;
  setSidebarRetainedSessionIds(sidebarRowSessionIds(model, options.showSubagentSessions ?? true, options.liveSectionKeys ?? new Set()));
  return model;
};
