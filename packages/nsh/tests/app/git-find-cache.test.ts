import { expect, test } from "nsh/test";

import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";

import { leafFindReads, settleFindRead, syncFindReads } from "../../src/app/git/git-find-cache";
import type { FindCache } from "../../src/app/git/git-find-cache";
import { createTextDiffDataFromPatch, diffDataToFileDiff } from "../../src/ui/diff-data";

test("Find retains one parsed generation per current source and drops a replaced subtree", async () => {
  const source = (filePath: string, revision: string): DiffFindSource => ({
    filePath, revision, layout: "inline",
    load: async () => {
      const patch = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-before\n+${revision}\n`;
      return diffDataToFileDiff("a.ts", createTextDiffDataFromPatch("a.ts", patch, "patch"));
    },
  });
  const staged = source("staged:a.ts", "1");
  const child = source("unstaged:sub/a.ts", "1");
  const initial = source("unstaged:sub/", "5");
  const empty: FindCache = { generation: 0, sources: [], reads: [] };
  let cache = syncFindReads(empty, [staged, initial]);
  const late = cache.reads[1];
  cache.reads = settleFindRead(cache.reads, cache.reads[0], await staged.load());
  const stagedResult = cache.reads[0].result;
  cache.reads = settleFindRead(cache.reads, late, { nestedSources: [child] });
  const childRead = leafFindReads(cache.reads)[1];
  cache.reads = settleFindRead(cache.reads, childRead, await child.load());
  expect(syncFindReads(cache, [{ ...staged }, { ...initial }])).toBe(cache);
  for (let n = 0; n < 100; n += 1) {
    const working = source(initial.filePath, n % 2 === 0 ? "6" : "5");
    cache = syncFindReads(cache, [staged, working]);
    expect(cache.reads[0].result).toBe(stagedResult);
    expect(leafFindReads(cache.reads)).toHaveLength(2);
    expect(cache.reads[1].result.kind).toBe("pending");
    expect(settleFindRead(cache.reads, late, { nestedSources: [child] })).toBe(cache.reads);
    expect(settleFindRead(cache.reads, childRead, await child.load())).toBe(cache.reads);
    cache.reads = settleFindRead(cache.reads, cache.reads[1], await working.load());
    expect(cache.reads[1].result).toMatchObject({ kind: "patch", diff: { additionLines: [`${working.revision}\n`] } });
  }
  expect(syncFindReads(cache, []).reads).toHaveLength(0);
});
