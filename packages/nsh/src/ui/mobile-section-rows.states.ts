import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";

const directory = "/workspace/openchamber";
const group: SessionGroup = {
  id: "main", label: "Main", branch: null, description: null, isMain: true, worktree: null, directory, sessions: [],
};
export const mobileSectionProject = { id: "project-1", path: directory, label: "OpenChamber", addedAt: 1 };

const nodes: SessionNode[] = [{
  children: [], worktree: null,
  session: {
    id: "ses_mobile_activity", projectID: mobileSectionProject.id, directory, title: "Review this change",
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 }, outcome: "failed",
  },
}];

type KeptRow = Extract<SessionSidebarRow, {
  kind: "activity-header" | "caption" | "project-header" | "group-header" | "folder-header" | "status";
}>;

export type MobileSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  row: KeptRow;
  repo?: boolean;
  removable?: boolean;
  active?: boolean;
  revealed?: boolean;
  armed?: boolean;
  machineName?: string;
};

const base = { key: "row", estimateSize: 40 };
const zone = { ...base, kind: "activity-header", activityKey: "work", collapsed: false } satisfies KeptRow;
const projects = { ...base, kind: "caption", caption: "projects", collapsed: false } satisfies KeptRow;
const project = {
  ...base, key: "project", kind: "project-header",
  section: { project: { ...mobileSectionProject, normalizedPath: directory }, groups: [group] }, collapsed: false,
} satisfies KeptRow;
const groupRow = {
  ...base, kind: "group-header", group, groupKey: "main", projectId: mobileSectionProject.id,
  collapsed: false, empty: false, allSessions: [], depth: 1, mixed: false, detailed: false,
} satisfies KeptRow;
const folder = {
  ...base, kind: "folder-header", group, folder: { id: "folder-1", name: "Release", createdAt: 1, sessionIds: [] },
  displayName: "Release", scopeKey: directory, scopeDirectory: directory, ownerKey: null,
  nodes: [], activityNodes: [], deleteSessions: [], projectId: mobileSectionProject.id, archived: false,
  collapsed: false, empty: false, depth: 2, dropEnabled: false, mixed: true, subFolderCount: 0, memberCount: 1,
} satisfies KeptRow;
const status = (state: Extract<KeptRow, { kind: "status" }>["status"]["state"], canGrantAccess = false, path: string | null = directory): KeptRow => ({
  ...base, kind: "status", group, groupKey: "main", status: { state, directory: path, canGrantAccess },
});

const state = (name: string, row: KeptRow, options: Omit<Partial<MobileSectionState>, "id" | "row"> = {}): MobileSectionState => ({
  id: `mobile-section-rows-${name}`, width: 360, direction: "ltr",
  row: row.kind === "folder-header" && name !== "folder" ? { ...row, folder: { ...row.folder, id: name } } : row,
  ...options,
});

export const mobileSectionStates = [
  state("zone", zone),
  state("zone-collapsed", { ...zone, collapsed: true, collapsedNodes: nodes }),
  state("zone-collapsed-empty", { ...zone, collapsed: true, collapsedNodes: [] }),
  state("zone-custom", { ...zone, label: "Робота над випуском" }),
  state("zone-unnamed", { ...zone, activityKey: "section:custom" }),
  state("projects", projects),
  state("projects-collapsed", { ...projects, collapsed: true, collapsedNodes: nodes }),
  state("projects-collapsed-empty", { ...projects, collapsed: true, collapsedNodes: [] }),
  state("projects-custom", { ...projects, label: "Workspace", caption: "section:custom" }),
  state("project", project, { repo: true }),
  state("project-collapsed", { ...project, collapsed: true, collapsedNodes: nodes }, { active: true }),
  state("project-collapsed-empty", { ...project, collapsed: true, collapsedNodes: [] }),
  state("project-ready-to-swipe", { ...project, key: "swipe" }, { removable: true }),
  state("project-revealed", { ...project, key: "revealed" }, { removable: true, revealed: true }),
  state("project-armed", { ...project, key: "armed" }, { removable: true, revealed: true, armed: true }),
  state("group", groupRow),
  state("group-collapsed", { ...groupRow, collapsed: true }),
  state("group-empty", { ...groupRow, empty: true }),
  state("folder", folder),
  state("folder-collapsed", { ...folder, collapsed: true, mixed: false }),
  state("folder-empty", { ...folder, empty: true, memberCount: 0 }),
  state("loading", status("loading")),
  state("ready", status("ready")),
  state("load-failed", status("load-failed")),
  state("initialization-failed", status("initialization-failed")),
  state("machine-failed", status("load-failed", false, "/nodes/0123456789ab/workspace"), { machineName: "Workshop" }),
  state("machine-initialization-failed", status("initialization-failed", false, "/nodes/0123456789ab/workspace"), { machineName: "Workshop" }),
  state("permission-denied", status("permission-denied", true), { width: 440 }),
  state("permission-denied-no-grant", status("permission-denied")),
  state("trust-paused", status("trust-paused")),
  state("trust-paused-no-path", status("trust-paused", false, null), { width: 440 }),
  state("narrow", { ...project, key: "narrow", section: { ...project.section, project: { ...project.section.project, label: "Інструменти для підготовки наступного випуску" } } }, { width: 200, repo: true }),
  state("rtl", { ...folder, displayName: "ملاحظات الإصدار", collapsed: true }, { direction: "rtl" }),
];

export function mobileSectionCases(selected?: string) {
  return mobileSectionStates.filter(({ id, armed }) => selected ? id === selected : !armed);
}

export function mobileSectionColumns(states: readonly MobileSectionState[]) {
  const split = Math.ceil(states.length / 2);
  return [states.slice(0, split), states.slice(split)];
}
