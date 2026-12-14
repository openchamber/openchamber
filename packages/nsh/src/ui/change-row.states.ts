import type { GitStatus } from "@/lib/api/types";

type StatusFile = GitStatus["files"][number];

export type ChangeRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    file: StatusFile;
    actionSymbol: "+" | "-";
    isReverting: boolean;
    stats?: { insertions: number; deletions: number };
    indentPx?: number;
    actionAtStart?: boolean;
    nameOnly?: boolean;
    showRevert?: boolean;
    isSelected?: boolean;
  };
};

const MODIFIED: StatusFile = { path: "packages/ui/src/components/views/git/ChangeRow.tsx", index: " ", working_dir: "M" };
const ADDED: StatusFile = { path: "packages/nsh/src/ui/change-row.tsx", index: "A", working_dir: " " };
const DELETED: StatusFile = { path: "README.md", index: "D", working_dir: " " };
const RENAMED: StatusFile = { path: "packages/nsh/src/ui/changed-path-label.tsx", previousPath: "packages/nsh/src/ui/path-label.tsx", index: "R", working_dir: " " };
const UNTRACKED: StatusFile = { path: "notes/дуже-довга-назва-файла-з-нотатками-до-релізу-бічної-панелі.md", index: "?", working_dir: "?" };
const CONFLICT: StatusFile = { path: "packages/ui/src/stores/useUIStore.ts", index: "U", working_dir: "U" };
const STATS = { insertions: 12, deletions: 3 };

export const changeRowStates: readonly ChangeRowState[] = [
  { id: "change-row-modified", width: 420, direction: "ltr", props: { file: MODIFIED, actionSymbol: "+", isReverting: false, stats: STATS } },
  { id: "change-row-added-staged", width: 420, direction: "ltr", props: { file: ADDED, actionSymbol: "-", isReverting: false, stats: { insertions: 140, deletions: 0 } } },
  { id: "change-row-deleted", width: 420, direction: "ltr", props: { file: DELETED, actionSymbol: "+", isReverting: false, stats: { insertions: 0, deletions: 48 } } },
  { id: "change-row-renamed", width: 420, direction: "ltr", props: { file: RENAMED, actionSymbol: "+", isReverting: false, stats: STATS } },
  { id: "change-row-untracked-long", width: 420, direction: "ltr", props: { file: UNTRACKED, actionSymbol: "+", isReverting: false } },
  { id: "change-row-conflict", width: 420, direction: "ltr", props: { file: CONFLICT, actionSymbol: "+", isReverting: false, stats: STATS } },
  { id: "change-row-reverting", width: 420, direction: "ltr", props: { file: MODIFIED, actionSymbol: "+", isReverting: true, stats: STATS } },
  { id: "change-row-selected", width: 420, direction: "ltr", props: { file: MODIFIED, actionSymbol: "+", isReverting: false, stats: STATS, isSelected: true } },
  { id: "change-row-action-start", width: 420, direction: "ltr", props: { file: MODIFIED, actionSymbol: "+", isReverting: false, stats: STATS, actionAtStart: true } },
  { id: "change-row-name-only", width: 420, direction: "ltr", props: { file: RENAMED, actionSymbol: "+", isReverting: false, stats: STATS, nameOnly: true, indentPx: 32 } },
  { id: "change-row-no-revert", width: 420, direction: "ltr", props: { file: ADDED, actionSymbol: "-", isReverting: false, stats: STATS, showRevert: false } },
  { id: "change-row-narrow", width: 200, direction: "ltr", props: { file: MODIFIED, actionSymbol: "+", isReverting: false, stats: STATS } },
  { id: "change-row-rtl", width: 420, direction: "rtl", props: { file: RENAMED, actionSymbol: "+", isReverting: false, stats: STATS } },
];
