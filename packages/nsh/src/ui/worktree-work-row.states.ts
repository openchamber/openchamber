import type { SessionGroup } from "@/components/session/sidebar/types";
import type { GuestMarkEntry, RowGuestMark } from "@/lib/guests/marks";
import type { InstalledGuest } from "@/lib/guests/types";
import type { Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";

export type WorktreeWorkRowFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  group: SessionGroup;
  depth: number;
  detailed: boolean;
  collapsed: boolean;
  empty: boolean;
  alwaysShowActions: boolean;
  variant?: "marks" | "scoped" | "machine" | "removing" | "selected" | "pinned-zone";
  branchFirst?: boolean;
  directoryUnavailable?: boolean;
};

export const project = { id: "project-a", path: "/workspace/openchamber", label: "OpenChamber" };
export const deployUrl = "https://deploy.example.test/preview";

const worktree = (branch: string, extra: Partial<WorktreeMetadata> = {}): WorktreeMetadata => ({
  path: `/workspace/openchamber-worktrees/${branch.replace(/\//g, "-")}`,
  projectDirectory: "/workspace/openchamber",
  branch,
  label: branch,
  ...extra,
});

const group = (branch: string, extra: Partial<WorktreeMetadata> = {}): SessionGroup => {
  const meta = worktree(branch, extra);
  return {
    id: `wt:${meta.path}`,
    label: branch,
    branch,
    description: null,
    isMain: false,
    worktree: meta,
    directory: meta.path,
    sessions: [],
  };
};

export const worktreeWorkRowStates: readonly WorktreeWorkRowFixtureState[] = [
  { id: "worktree-work-row-tree", width: 300, direction: "ltr", group: group("feature/work-row"), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-tree-expandable", width: 300, direction: "ltr", group: group("feature/expandable"), depth: 1, detailed: false, collapsed: false, empty: false, alwaysShowActions: false },
  { id: "worktree-work-row-detailed", width: 300, direction: "ltr", group: group("feature/detailed"), depth: 0, detailed: true, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-mobile", width: 360, direction: "ltr", group: group("feature/mobile"), depth: 0, detailed: false, collapsed: true, empty: false, alwaysShowActions: true },
  { id: "worktree-work-row-long", width: 300, direction: "ltr", group: group("feature/a-branch-name-long-enough-to-truncate-in-the-sidebar-row"), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-narrow", width: 160, direction: "ltr", group: group("feature/narrow"), depth: 0, detailed: true, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-missing", width: 300, direction: "ltr", group: group("feature/missing", { worktreeStatus: "missing" }), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-pinned", width: 300, direction: "ltr", group: group("feature/pinned", { pinnedAt: 1 }), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: false },
  { id: "worktree-work-row-pinned-zone", width: 300, direction: "ltr", group: group("feature/pinned-zone", { pinnedAt: 1 }), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: false, variant: "pinned-zone" },
  { id: "worktree-work-row-removing", width: 300, direction: "ltr", group: group("feature/removing"), depth: 0, detailed: false, collapsed: true, empty: true, alwaysShowActions: true, variant: "removing" },
  { id: "worktree-work-row-selected", width: 300, direction: "ltr", group: group("feature/selected"), depth: 0, detailed: true, collapsed: true, empty: true, alwaysShowActions: false, variant: "selected" },
];

export const markedGroup = group("feature-login");
const guest = (id: string, name: string, entry?: string): InstalledGuest => ({
  id, name, icon: "window", source: "path", marks: true, entry,
  capabilities: { requested: ["service", "marks"], granted: ["service", "marks"] },
});
export const guests = [guest("ci", "CI Watch", "panel/index.html"), guest("deploy", "Deploy Log")];
export const scopes = [project.path, "/elsewhere"];
const branchMark = { icon: "check", tone: "success", text: "2 checks failed" } satisfies GuestMarkEntry["mark"];
const folderMark = { icon: "check", tone: "success", text: "Preview is up", url: deployUrl } satisfies GuestMarkEntry["mark"];
export const guestEntries: GuestMarkEntry[] = [
  { guestId: "ci", target: { directory: project.path, branch: "feature-login" }, mark: branchMark },
  { guestId: "deploy", target: { directory: markedGroup.directory ?? "" }, mark: folderMark },
  { guestId: "deploy", target: { directory: project.path, branch: "main" }, mark: { ...folderMark, text: "On another branch" } },
  { guestId: "ci", target: { sessionId: "ses_elsewhere" }, mark: { ...branchMark, text: "On a session" } },
];
export const rowMarks: RowGuestMark[] = [
  { ...branchMark, guestId: "ci", guestName: "CI Watch", order: 0, panel: true, url: null },
  { ...folderMark, guestId: "deploy", guestName: "Deploy Log", order: 1, panel: false },
];

export const machine = { nodeId: "f0f00f5875a1", name: "island", directory: "/nodes/f0f00f5875a1/home/me/app-fix" };
export const machineBranch = "fix/login";
export const machineTitle = "Fix login m1";
const machineSession = (id: string, title: string): Session => ({
  id, title, directory: machine.directory, projectID: project.id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});
const machineGroup: SessionGroup = {
  id: `node:${machine.directory}`, label: "app-fix", branch: null, description: null, isMain: false,
  directory: machine.directory, worktree: null, machine,
  sessions: [machineSession("m1", machineTitle), machineSession("m2", "Fix login m2")].map((session) => ({ session, children: [], worktree: null })),
};
const marked = { ...worktreeWorkRowStates[0], group: markedGroup, variant: "marks" } as const;
const machineCase = { ...worktreeWorkRowStates[1], group: machineGroup, variant: "machine", depth: 0 } as const;
export const worktreeWorkRowExtraStates: readonly WorktreeWorkRowFixtureState[] = [
  { id: "worktree-work-row-rtl", width: 225, direction: "rtl", group: group("feature/rtl", { title: "مراجعة الإصدار وتجربة التفاصيل" }), depth: 0, detailed: true, collapsed: true, empty: true, alwaysShowActions: true },
  { ...marked, id: "worktree-work-row-marks" },
  { ...marked, id: "worktree-work-row-marks-detailed", detailed: true },
  { ...marked, id: "worktree-work-row-marks-scoped", variant: "scoped" },
  { ...machineCase, id: "worktree-work-row-machine" },
  { ...machineCase, id: "worktree-work-row-machine-detailed", detailed: true },
  { ...machineCase, id: "worktree-work-row-machine-branch", branchFirst: true },
  { ...machineCase, id: "worktree-work-row-machine-branch-detailed", branchFirst: true, detailed: true },
  { ...machineCase, id: "worktree-work-row-machine-disabled", alwaysShowActions: true, directoryUnavailable: true },
];
