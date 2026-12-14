import type { GitStatus } from "@/lib/api/types";

type ChangedFile = GitStatus["files"][number];

export type ChangesPanelGroupState = {
  id: string;
  title: string;
  statsScope: "staged" | "working";
  actionSymbol: "+" | "-";
  actionAllLabel: string;
  entries: ChangedFile[];
};

export type ChangesPanelState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  groups: readonly ChangesPanelGroupState[];
  selectedKey: string | null;
  revertAll: boolean;
  revertIn: { directory: string; label: string } | null;
};

const STAGED: ChangesPanelGroupState = {
  id: "staged",
  title: "Staged",
  statsScope: "staged",
  actionSymbol: "-",
  actionAllLabel: "Unstage all",
  entries: [
    { path: "packages/nsh/src/ui/button.tsx", index: "M", working_dir: " " },
    { path: "packages/nsh/src/ui/dialog/dialog.tsx", index: "A", working_dir: " " },
  ],
};

const WORKING: ChangesPanelGroupState = {
  id: "working",
  title: "Changes",
  statsScope: "working",
  actionSymbol: "+",
  actionAllLabel: "Stage all",
  entries: [
    { path: "README.md", index: " ", working_dir: "M" },
    { path: "packages/ui/src/components/views/git/ChangesPanel.tsx", index: " ", working_dir: "M" },
    { path: "packages/ui/src/components/views/git/old-name.ts", index: " ", working_dir: "D" },
  ],
};

export const CHANGES_PANEL_DIFF_STATS: NonNullable<GitStatus["diffStats"]> = {
  staged: {
    "packages/nsh/src/ui/button.tsx": { insertions: 12, deletions: 3 },
    "packages/nsh/src/ui/dialog/dialog.tsx": { insertions: 140, deletions: 0 },
  },
  working: {
    "README.md": { insertions: 2, deletions: 2 },
    "packages/ui/src/components/views/git/ChangesPanel.tsx": { insertions: 31, deletions: 18 },
    "packages/ui/src/components/views/git/old-name.ts": { insertions: 0, deletions: 54 },
  },
};

const state = (id: string, extra: Partial<ChangesPanelState> = {}): ChangesPanelState => ({
  id, width: 360, height: 360, direction: "ltr", groups: [STAGED, WORKING], selectedKey: null, revertAll: true, revertIn: null, ...extra,
});

export const changesPanelStates: readonly ChangesPanelState[] = [
  state("changes-panel-base"),
  state("changes-panel-selected", { selectedKey: "working:README.md" }),
  state("changes-panel-working-only", { groups: [WORKING], revertAll: false }),
  state("changes-panel-revert-in", { revertIn: { directory: "/workspace/openchamber", label: "openchamber" } }),
  state("changes-panel-empty", { groups: [], height: 120 }),
  state("changes-panel-narrow", { width: 220 }),
  state("changes-panel-rtl", { direction: "rtl" }),
];
