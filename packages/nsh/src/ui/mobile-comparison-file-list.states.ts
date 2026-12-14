import type { ComparisonFileListItem } from "./mobile-comparison-file-list";

export type MobileComparisonFileListFixtureState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  files: ComparisonFileListItem[];
};

const files: ComparisonFileListItem[] = [
  { path: "packages/ui/src/apps/MobileComparisonFileList.tsx", status: "M", insertions: 12, deletions: 3 },
  { path: "packages/nsh/src/ui/mobile-comparison-file-list.tsx", status: "A", insertions: 80, deletions: 0 },
  { path: "packages/ui/src/old/RemovedFile.tsx", status: "D", insertions: 0, deletions: 42 },
  { path: "packages/ui/src/apps/Renamed.tsx", status: "R", insertions: 0, deletions: 0, previousPath: "packages/ui/src/apps/Original.tsx" },
  { path: "docs/copied.md", status: "C", insertions: 2, deletions: 0, previousPath: "docs/source.md" },
];

const many: ComparisonFileListItem[] = Array.from({ length: 24 }, (_, index) => ({
  path: `packages/ui/src/generated/file-${String(index + 1).padStart(2, "0")}.ts`,
  status: index % 3 === 0 ? "A" : "M",
  insertions: index * 3,
  deletions: index % 2,
}));

export const mobileComparisonFileListStates: readonly MobileComparisonFileListFixtureState[] = [
  { id: "mobile-comparison-file-list", width: 390, height: 360, direction: "ltr", files },
  { id: "mobile-comparison-file-list-scrolling", width: 390, height: 300, direction: "ltr", files: many },
  { id: "mobile-comparison-file-list-empty", width: 390, height: 120, direction: "ltr", files: [] },
  {
    id: "mobile-comparison-file-list-other-status",
    width: 390,
    height: 200,
    direction: "ltr",
    files: [
      { path: "packages/ui/src/typechange.ts", status: "T", insertions: 0, deletions: 0 },
      { path: "docs/посібник-користувача-з-дуже-довгою-назвою-файлу.md", status: "M", insertions: 1200, deletions: 980 },
    ],
  },
  { id: "mobile-comparison-file-list-narrow", width: 240, height: 360, direction: "ltr", files },
  { id: "mobile-comparison-file-list-rtl", width: 390, height: 360, direction: "rtl", files },
];
