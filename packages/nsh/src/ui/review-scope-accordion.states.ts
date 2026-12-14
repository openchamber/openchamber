import type { FileEntry } from "@/components/views/diffView/types";

export const REVIEW_SCOPE_ACCORDION_ID = "review-scope-accordion";

const file = (path: string, insertions: number, deletions: number, isNew = false): FileEntry => ({
  path,
  index: isNew ? "A" : "M",
  working_dir: " ",
  insertions,
  deletions,
  isNew,
});

export const reviewScopeAccordionFiles: FileEntry[] = [
  file("packages/nsh/src/ui/review-scope-accordion.tsx", 64, 0, true),
  file("packages/ui/src/components/views/git/ReviewScopeAccordion.tsx", 3, 1),
  file("packages/ui/src/components/views/diffView/StackedDiffWindow.tsx", 12, 7),
];

export const reviewScopeAccordionExpanded = ["packages/ui/src/components/views/git/ReviewScopeAccordion.tsx"];
export const reviewScopeAccordionRevealKey = "packages/ui/src/components/views/diffView/StackedDiffWindow.tsx";

export const reviewFolder = "ملفات/خطة-الإصدار/";
export const reviewNestedReveal = `${reviewFolder}settings/long-file-name.ts`;
export const reviewLargeFiles = [
  ...Array.from({ length: 998 }, (_, index) => file(`src/review/entry-${index}.ts`, 2, 1)),
  file(reviewFolder, 4, 2),
  file("src/review/final-file.ts", 2, 1),
];

export const reviewScopes: { id: string; files: FileEntry[]; width: number; height: number; dir: "ltr" | "rtl"; findRevealKey: string }[] = [
  { id: REVIEW_SCOPE_ACCORDION_ID, files: reviewScopeAccordionFiles, width: 460, height: 210, dir: "ltr", findRevealKey: reviewScopeAccordionRevealKey },
  { id: "review-scope-empty", files: [], width: 300, height: 90, dir: "ltr", findRevealKey: "missing.ts" },
  { id: "review-scope-windowed", files: reviewLargeFiles, width: 255, height: 214, dir: "rtl", findRevealKey: reviewNestedReveal },
];
