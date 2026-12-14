import type { SidebarRefLink } from "@/components/session/sidebar/sessions/SidebarRefLinks";
import type { RowPlace } from "@/components/session/sidebar/types";
import type { ProjectEntry } from "@/lib/api/types";

export type SessionRowRenameFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  depth: number;
  isTwoLineRow: boolean;
  isOneLineTimelineRow?: boolean;
  isActive?: boolean;
  repeat?: boolean;
  project?: ProjectEntry | null;
  branchLabel?: string | null;
  branchPlace?: RowPlace | null;
  machineName?: string | null;
  primaryRef?: SidebarRefLink | null;
  moreRefCount?: number;
  goal?: string;
  draft: string;
};

const project: ProjectEntry = { id: "proj_openchamber", path: "/workspace/openchamber", label: "openchamber", color: "#3b82f6" };

const pr: SidebarRefLink = {
  key: "pr-1234",
  icon: "git-pull-request",
  label: "#1234",
  status: "open",
  text: "Port the session row",
  title: "Port the session row",
  color: "#22c55e",
  url: "https://github.com/example/openchamber/pull/1234",
};

export const sessionRowRenameStates: readonly SessionRowRenameFixtureState[] = [
  { id: "session-row-rename-tree", width: 300, direction: "ltr", depth: 0, isTwoLineRow: false, draft: "Fix the sidebar scroll" },
  { id: "session-row-rename-tree-nested", width: 300, direction: "ltr", depth: 2, isTwoLineRow: false, draft: "" },
  { id: "session-row-rename-timeline", width: 300, direction: "ltr", depth: 0, isTwoLineRow: true, project, branchLabel: "feature/session-row", primaryRef: pr, moreRefCount: 2, draft: "Port the session row" },
  { id: "session-row-rename-timeline-active", width: 300, direction: "ltr", depth: 0, isTwoLineRow: true, isActive: true, project, branchLabel: "main", branchPlace: "machine", machineName: "build-box", draft: "Port the session row" },
  { id: "session-row-rename-timeline-repeat", width: 300, direction: "ltr", depth: 1, isTwoLineRow: true, isActive: true, repeat: true, project, branchPlace: "space", draft: "Port the session row" },
  { id: "session-row-rename-timeline-compact", width: 300, direction: "ltr", depth: 0, isTwoLineRow: true, isOneLineTimelineRow: true, project, primaryRef: pr, draft: "Port the session row" },
  { id: "session-row-rename-long", width: 300, direction: "ltr", depth: 1, isTwoLineRow: false, draft: "A session title long enough to scroll inside the rename field past its end" },
  { id: "session-row-rename-narrow", width: 160, direction: "ltr", depth: 0, isTwoLineRow: true, project, branchLabel: "main", draft: "Port the session row" },
  { id: "session-row-rename-rtl", width: 300, direction: "rtl", depth: 0, isTwoLineRow: true, project, branchLabel: "main", primaryRef: pr, draft: "Port the session row" },
  { id: "session-row-rename-timeline-machine-generic", width: 300, direction: "ltr", depth: 0, isTwoLineRow: true, branchPlace: "machine", primaryRef: { ...pr, color: undefined }, goal: "Finish the port", draft: "Review the result" },
];
