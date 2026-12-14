import type { Metadata } from "@/lib/opencode/model";

import type { ApplyPatchFileEntry } from "./apply-patch-file-buttons";

export const APPLY_PATCH_DIRECTORY = "/workspace/project";
export const APPLY_PATCH_OPEN_DIFF_LABEL_KEY = "chat.toolPart.openFileDiff";

export type ApplyPatchFileButtonsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  files: Metadata[];
  entries: ApplyPatchFileEntry[];
  openable: boolean;
  animate: boolean;
  showFileIcons: boolean;
  textClassName?: string;
  textClass?: string;
};

const first: Metadata = { file: "/workspace/project/src/first.ts", additions: 1, deletions: 1, status: "modified" };
const second: Metadata = { file: "src/second.ts", additions: 12, deletions: 4, status: "modified" };
const gone: Metadata = { file: "src/gone.ts", additions: 0, deletions: 3, status: "deleted" };
const noCounts: Metadata = { file: "docs/notes.md", status: "modified" };
const long: Metadata = { file: "packages/ui/src/components/chat/message/parts/a-patch-file-with-a-very-long-name-that-truncates.tsx", additions: 7, deletions: 0, status: "added" };

const moved: Metadata = { filePath: "/workspace/project/old.ts", movePath: "/workspace/project/new.ts" };
const legacy: Metadata = { relativePath: "legacy.ts" };
const removedByType: Metadata = { filePath: "src/old-api.ts", type: "delete" };
const firstAgain: Metadata = { file: "src/first.ts", additions: "2", deletions: 0, status: "modified" };

const entry = (file: Metadata, path: string, added: number | null, removed: number | null): ApplyPatchFileEntry => ({
  file, path, name: path.split("/").pop() || path, added, removed,
});

const FIRST = entry(first, "src/first.ts", 1, 1);
const SECOND = entry(second, "src/second.ts", 12, 4);
const GONE = entry(gone, "src/gone.ts", 0, 3);
const NO_COUNTS = entry(noCounts, "docs/notes.md", null, null);
const LONG = entry(long, "packages/ui/src/components/chat/message/parts/a-patch-file-with-a-very-long-name-that-truncates.tsx", 7, 0);

const MOVED = entry(moved, "new.ts", null, null);
const LEGACY = entry(legacy, "legacy.ts", null, null);
const REMOVED_BY_TYPE = entry(removedByType, "src/old-api.ts", null, null);
const FIRST_MERGED = entry(first, "src/first.ts", 3, 1);

const base = { width: 480, direction: "ltr" as const, openable: true, animate: false, showFileIcons: true };

export const applyPatchFileButtonsStates: readonly ApplyPatchFileButtonsState[] = [
  { ...base, id: "patch-files", files: [first, second, gone], entries: [FIRST, SECOND, GONE] },
  { ...base, id: "patch-files-static", files: [first, second], entries: [FIRST, SECOND], openable: false },
  { ...base, id: "patch-files-no-icons", files: [first, noCounts], entries: [FIRST, NO_COUNTS], showFileIcons: false },
  { ...base, id: "patch-files-single", files: [first], entries: [FIRST] },
  { ...base, id: "patch-files-long", files: [long, second], entries: [LONG, SECOND], width: 240 },
  { ...base, id: "patch-files-legacy", files: [moved, legacy, removedByType], entries: [MOVED, LEGACY, REMOVED_BY_TYPE] },
  { ...base, id: "patch-files-merged", files: [first, firstAgain, second], entries: [FIRST_MERGED, SECOND] },
  { ...base, id: "patch-files-animated", files: [first, second], entries: [FIRST, SECOND], animate: true },
  { ...base, id: "patch-files-meta", files: [first, second, gone], entries: [FIRST, SECOND, GONE], textClassName: "typography-meta", textClass: "text-[12.5px] leading-[18px]" },
  { ...base, id: "patch-files-rtl", files: [first, second, gone], entries: [FIRST, SECOND, GONE], direction: "rtl" },
];
