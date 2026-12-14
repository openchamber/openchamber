import type { TurnChangedFile } from "@/components/chat/lib/turns/types";

export type TurnChangedFilePillsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  files: TurnChangedFile[];
  turnId?: string;
  isLatestTurn: boolean;
};

const few: TurnChangedFile[] = [
  { file: "packages/ui/src/components/chat/message/body/TurnChangedFilePills.tsx", additions: 42, deletions: 7 },
  { file: "packages/ui/src/lib/utils.ts", additions: 3, deletions: 0 },
  { file: "README.md" },
];

const many: TurnChangedFile[] = [
  ...few,
  { file: "packages/web/server/index.js", additions: 120, deletions: 64 },
  { file: "packages/nsh/src/ui/icon.tsx", additions: 1, deletions: 1 },
  { file: "docs/guide.md", additions: 9, deletions: 2 },
];

export const turnChangedFilePillsStates: readonly TurnChangedFilePillsState[] = [
  { id: "pills-latest", width: 640, direction: "ltr", files: few, isLatestTurn: true },
  { id: "pills-overflow", width: 640, direction: "ltr", files: many, isLatestTurn: true },
  { id: "pills-earlier-turn", width: 640, direction: "ltr", files: few, turnId: "turn-2", isLatestTurn: false },
  { id: "pills-static", width: 640, direction: "ltr", files: few, isLatestTurn: false },
  {
    id: "pills-outside-diff", width: 640, direction: "ltr", isLatestTurn: true,
    files: [{ file: "packages/ui/src/stores/useUIStore.ts", additions: 2, deletions: 2, inTurnDiff: false }, ...few.slice(1)],
  },
  {
    id: "pills-long-name", width: 640, direction: "ltr", isLatestTurn: true,
    files: [{ file: "packages/ui/src/components/views/walkthrough/a-file-with-an-extremely-long-name-that-truncates-in-its-pill.tsx", additions: 5, deletions: 1 }],
  },
  { id: "pills-narrow", width: 200, direction: "ltr", files: many, isLatestTurn: true },
  { id: "pills-rtl", width: 640, direction: "rtl", files: many, isLatestTurn: true },
  { id: "pills-empty", width: 640, direction: "ltr", files: [], isLatestTurn: true },
];
