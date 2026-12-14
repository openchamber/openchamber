export type SessionSidebarFixtureSpacing = "pb-4" | "pb-3" | "pb-2" | "pb-1.5" | "pb-0.5";

export type SessionSidebarFixtureRow = {
  key: string;
  kind: "project-header" | "group-header" | "session";
  label: string;
  depth: number;
  estimateSize: number;
  treeGuides?: readonly { level: number; end: boolean }[];
  group?: { isMain: boolean; worktree: null };
  spacingAfter?: SessionSidebarFixtureSpacing;
};

const project = (key: string, label: string, spacingAfter?: SessionSidebarFixtureSpacing): SessionSidebarFixtureRow => ({
  key, kind: "project-header", label, depth: 0, estimateSize: 32, spacingAfter,
});

const group = (key: string, label: string, isMain: boolean): SessionSidebarFixtureRow => ({
  key, kind: "group-header", label, depth: 0, estimateSize: 28, group: { isMain, worktree: null },
});

const session = (
  key: string,
  label: string,
  depth = 1,
  options: { guides?: readonly { level: number; end: boolean }[]; spacingAfter?: SessionSidebarFixtureSpacing } = {},
): SessionSidebarFixtureRow => ({
  key, kind: "session", label, depth, estimateSize: 28, treeGuides: options.guides, spacingAfter: options.spacingAfter,
});

const treeRows = (longLabels: boolean): readonly SessionSidebarFixtureRow[] => [
  project("project-a", longLabels ? "openchamber-native-shell-port-with-a-very-long-project-name" : "openchamber"),
  group("project-a:main", "main", true),
  session("s1", longLabels ? "Port the session sidebar rows to Native Shell and keep the tree guides lined up" : "Port the sidebar rows"),
  session("s1-child-1", "Measure the rows", 2, { guides: [{ level: 1, end: false }] }),
  session("s1-child-2", "Check the guides", 2, { guides: [{ level: 1, end: true }], spacingAfter: "pb-1.5" }),
  group("project-a:feature", "feature/sidebar", false),
  session("s2", "Review the divider", 1, { spacingAfter: "pb-3" }),
  project("project-b", "website"),
  group("project-b:main", "main", true),
  session("s3", "Write the release notes", 1, { spacingAfter: "pb-3" }),
  project("project-c", "docs"),
];

export const sessionSidebarRowsManyRows: readonly SessionSidebarFixtureRow[] = [
  project("many", "monorepo"),
  ...Array.from({ length: 60 }, (_, index) => session(`many-${index + 1}`, `Session ${index + 1}`)),
];

export type SessionSidebarRowsState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  rows: readonly SessionSidebarFixtureRow[];
  projectDivider: boolean;
};

export const sessionSidebarRowsStates: readonly SessionSidebarRowsState[] = [
  { id: "session-sidebar-rows-base", width: 280, height: 380, direction: "ltr", rows: treeRows(false), projectDivider: true },
  { id: "session-sidebar-rows-no-divider", width: 280, height: 380, direction: "ltr", rows: treeRows(false), projectDivider: false },
  { id: "session-sidebar-rows-long", width: 280, height: 380, direction: "ltr", rows: treeRows(true), projectDivider: true },
  { id: "session-sidebar-rows-narrow", width: 160, height: 380, direction: "ltr", rows: treeRows(false), projectDivider: true },
  { id: "session-sidebar-rows-rtl", width: 280, height: 380, direction: "rtl", rows: treeRows(false), projectDivider: true },
  { id: "session-sidebar-rows-many", width: 280, height: 240, direction: "ltr", rows: sessionSidebarRowsManyRows, projectDivider: true },
];

export const SESSION_SIDEBAR_ROWS_GUIDE_SLOT_PX = 6;
export const SESSION_SIDEBAR_ROWS_INDENT_PX = 16;
