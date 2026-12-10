type PlainDiffFallbackCase = {
  id: string;
  diff: string;
  scroll?: number | "end";
};

function addedFilePatch(lines: number) {
  return [
    "--- /dev/null",
    "+++ b/items.txt",
    `@@ -0,0 +1,${lines} @@`,
    ...Array.from({ length: lines }, (_, index) => `+item-${String(index + 1).padStart(4, "0")}`),
  ].join("\n");
}

export const PLAIN_DIFF_FALLBACK_WIDTH = 288;

export const plainDiffFallbackStates: PlainDiffFallbackCase[] = [
  {
    id: "plain-diff-short",
    diff: [
      "--- a/config.ts",
      "+++ b/config.ts",
      "@@ -1,2 +1,2 @@",
      " export const config = {",
      "-  retries: 2 };",
      "+  retries: 3 };",
    ].join("\n"),
  },
  {
    id: "plain-diff-wrapped",
    diff: [
      "--- a/cache.ts",
      "+++ b/cache.ts",
      "@@ -1 +1 @@",
      '-const key = "session";',
      '+const key = "session_cache_for_pinned_conversations_with_unread_messages_and_pending_file_changes";',
    ].join("\n"),
  },
  { id: "plain-diff-scrollable", diff: addedFilePatch(64), scroll: 128 },
  { id: "plain-diff-capped", diff: addedFilePatch(2_001), scroll: "end" },
];
