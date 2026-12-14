export type MobileDiffDetailState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  kind: "detail" | "clean";
  path: string;
  previousPath?: string;
  subtitle?: string;
  diff: { original: string; modified: string; isBinary?: boolean } | null;
  fileExists: boolean;
  unavailableReason?: "nested_repository" | "untracked_directory" | null;
  error?: string | null;
  reviewable: boolean;
  isReviewed: boolean;
};

const base = {
  width: 390,
  height: 300,
  direction: "ltr",
  kind: "detail",
  path: "packages/ui/src/sync/reconnect.ts",
  subtitle: "Unstaged",
  diff: null,
  fileExists: true,
  reviewable: true,
  isReviewed: false,
} as const;

const text = {
  original: "const retries = 3;\nconnect();\n",
  modified: "const retries = 5;\nconnect({ backoff: true });\n",
};

export const mobileDiffDetailStates: readonly MobileDiffDetailState[] = [
  { id: "mobile-diff-detail-loading", ...base },
  { id: "mobile-diff-detail-missing", ...base, fileExists: false, reviewable: false },
  { id: "mobile-diff-detail-nested", ...base, unavailableReason: "nested_repository" },
  { id: "mobile-diff-detail-untracked", ...base, unavailableReason: "untracked_directory" },
  { id: "mobile-diff-detail-error", ...base, error: "fatal: bad object HEAD", isReviewed: true },
  { id: "mobile-diff-detail-binary", ...base, path: "assets/logo.bin", diff: { original: "", modified: "", isBinary: true } },
  {
    id: "mobile-diff-detail-renamed",
    ...base,
    path: "packages/ui/src/sync/retry.ts",
    previousPath: "packages/ui/src/sync/reconnect.ts",
    diff: { original: text.original, modified: text.original },
  },
  { id: "mobile-diff-detail-image", ...base, path: "docs/screenshot.png", diff: { original: "", modified: "" } },
  { id: "mobile-diff-detail-text", ...base, height: 360, diff: text },
  { id: "mobile-diff-detail-clean", ...base, kind: "clean" },
  { id: "mobile-diff-detail-rtl", ...base, direction: "rtl", path: "docs/מדריך/התקנה.md", error: "שגיאה בטעינה" },
];
