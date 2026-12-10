import { describe, expect, test } from "bun:test";
import {
  buildDiffFileFingerprint,
  buildWalkthroughFileFingerprints,
  buildWalkthroughWorkingTreeFingerprints,
  doesReviewedFingerprintMatch,
  mergeReviewedFingerprint,
  reviewedFilesScopeFromWalkthrough,
  reviewedFilesScopeKey
} from "@/lib/reviewedFiles";
const hunk = (path, patch, extra = {}) => ({
  id: `${path}:${patch.length}`,
  path,
  oldPath: null,
  status: "modified",
  scope: "working",
  header: "@@ -1 +1 @@",
  newStart: 1,
  added: 1,
  deleted: 1,
  patch,
  ...extra
});

describe("reviewedFilesScopeFromWalkthrough", () => {
  test("working tree scopes", () => {
    expect([
      reviewedFilesScopeFromWalkthrough({ kind: "working-tree", scope: "staged" }),
      reviewedFilesScopeFromWalkthrough({ kind: "working-tree", scope: "working" }),
      reviewedFilesScopeFromWalkthrough({ kind: "working-tree", scope: "unstaged" })
    ]);
  });
  test("branch", () => {
    expect(reviewedFilesScopeFromWalkthrough({ kind: "branch", baseRef: "main", headRef: "feature/x" }));
  });
  test("commit", () => {
    expect(reviewedFilesScopeFromWalkthrough({ kind: "commit", hash: "abc123" }));
  });
  test("pr with and without source repo", () => {
    expect([
      reviewedFilesScopeFromWalkthrough({ kind: "pr", number: 42 }),
      reviewedFilesScopeFromWalkthrough({ kind: "pr", number: 7, sourceRepo: { owner: "o", repo: "r" }, revision: "rev", linked: true })
    ]);
  });
});

describe("reviewedFilesScopeKey", () => {
  test("working tree", () => {
    expect([
      reviewedFilesScopeKey("local", "/repo/", { kind: "working-tree", scope: "working" }),
      reviewedFilesScopeKey("local", "/repo", { kind: "working-tree", scope: "staged" })
    ]);
  });
  test("branch and commit", () => {
    expect([
      reviewedFilesScopeKey("rt", "/repo", { kind: "branch", baseRef: "main", headRef: "dev" }),
      reviewedFilesScopeKey("rt", "/repo", { kind: "commit", hash: "deadbeef" })
    ]);
  });
  test("pr", () => {
    expect([
      reviewedFilesScopeKey("rt", "/repo", { kind: "pr", number: 1 }),
      reviewedFilesScopeKey("rt", "/repo", { kind: "pr", number: 2, sourceRepo: { owner: "me", repo: "fork" } })
    ]);
  });
  test("turn with and without id", () => {
    expect([
      reviewedFilesScopeKey("rt", "/repo", { kind: "turn", sessionId: "s1" }),
      reviewedFilesScopeKey("rt", "/repo", { kind: "turn", sessionId: "s1", turnId: "t9" })
    ]);
  });
  test("windows and odd directories", () => {
    expect([
      reviewedFilesScopeKey("rt", "c:\\Users\\me\\repo\\", { kind: "commit", hash: "h" }),
      reviewedFilesScopeKey("rt", "  /repo  ", { kind: "commit", hash: "h" }),
      reviewedFilesScopeKey("rt", "", { kind: "commit", hash: "h" }),
      reviewedFilesScopeKey("", "/", { kind: "commit", hash: "" })
    ]);
  });
});

describe("buildWalkthroughFileFingerprints", () => {
  test("empty", () => {
    expect(buildWalkthroughFileFingerprints([]));
  });
  test("one hunk", () => {
    expect(buildWalkthroughFileFingerprints([hunk("a.ts", `+x
-y`)]));
  });
  test("several hunks grouped by path", () => {
    expect(buildWalkthroughFileFingerprints([
      hunk("a.ts", "+1"),
      hunk("b.ts", "+2"),
      hunk("a.ts", "+3")
    ]));
  });
  test("status and old path change the hash", () => {
    expect([
      buildWalkthroughFileFingerprints([hunk("a.ts", "+1")]),
      buildWalkthroughFileFingerprints([hunk("a.ts", "+1", { status: "added" })]),
      buildWalkthroughFileFingerprints([hunk("a.ts", "+1", { status: "renamed", oldPath: "old.ts" })])
    ]);
  });
  test("unicode and long patches", () => {
    expect(buildWalkthroughFileFingerprints([
      hunk("ü.ts", "+привіт \uD83D\uDE42"),
      hunk("long.ts", `+line
`.repeat(2000))
    ]));
  });
});

describe("buildWalkthroughWorkingTreeFingerprints", () => {
  test("splits staged from working", () => {
    expect(buildWalkthroughWorkingTreeFingerprints([
      hunk("a.ts", "+1", { scope: "staged" }),
      hunk("a.ts", "+2", { scope: "working" }),
      hunk("b.ts", "+3", { scope: "other" })
    ]));
  });
  test("empty", () => {
    expect(buildWalkthroughWorkingTreeFingerprints([]));
  });
});
const file = { path: "a.ts", index: "M", working_dir: " ", insertions: 3, deletions: 1 };

describe("buildDiffFileFingerprint", () => {
  test("status meta only", () => {
    expect([
      buildDiffFileFingerprint(file),
      buildDiffFileFingerprint({ ...file, previousPath: "old.ts" }),
      buildDiffFileFingerprint(file, {})
    ]);
  });
  test("revision meta", () => {
    expect([buildDiffFileFingerprint(file, { revision: "r1" }), buildDiffFileFingerprint(file, { revision: "" })]);
  });
  test("patch hash", () => {
    expect([
      buildDiffFileFingerprint(file, { patch: "+a" }),
      buildDiffFileFingerprint(file, { patch: "" }),
      buildDiffFileFingerprint(file, { revision: "r", patch: "+a" })
    ]);
  });
  test("original and modified", () => {
    expect([
      buildDiffFileFingerprint(file, { original: "a", modified: "b" }),
      buildDiffFileFingerprint(file, { original: "a" }),
      buildDiffFileFingerprint(file, { modified: "b" }),
      buildDiffFileFingerprint(file, { original: "", modified: "" })
    ]);
  });
  test("patch wins over contents", () => {
    expect(buildDiffFileFingerprint(file, { patch: "p", original: "a", modified: "b" }));
  });
});

describe("doesReviewedFingerprintMatch", () => {
  test("no current", () => {
    expect([doesReviewedFingerprintMatch({ meta: "a" }), doesReviewedFingerprintMatch({}, undefined)]);
  });
  test("meta", () => {
    expect([
      doesReviewedFingerprintMatch({ meta: "a" }, { meta: "a" }),
      doesReviewedFingerprintMatch({ meta: "a" }, { meta: "b" }),
      doesReviewedFingerprintMatch({ meta: "a" }, {}),
      doesReviewedFingerprintMatch({}, { meta: "b" })
    ]);
  });
  test("patch hash", () => {
    expect([
      doesReviewedFingerprintMatch({ patchHash: "1" }, { patchHash: "1" }),
      doesReviewedFingerprintMatch({ patchHash: "1" }, { patchHash: "2" }),
      doesReviewedFingerprintMatch({ meta: "a", patchHash: "1" }, { meta: "a", patchHash: "2" })
    ]);
  });
  test("walkthrough hash", () => {
    expect([
      doesReviewedFingerprintMatch({ walkthroughHash: "x" }, { walkthroughHash: "x" }),
      doesReviewedFingerprintMatch({ walkthroughHash: "x" }, { walkthroughHash: "y" }),
      doesReviewedFingerprintMatch({ walkthroughHash: "x" }, { meta: "m" })
    ]);
  });
});

describe("mergeReviewedFingerprint", () => {
  test("nothing new", () => {
    expect([
      mergeReviewedFingerprint({ meta: "a" }, {}),
      mergeReviewedFingerprint({ meta: "a" }, { meta: "b" }),
      mergeReviewedFingerprint({}, {})
    ]);
  });
  test("fills missing fields", () => {
    expect([
      mergeReviewedFingerprint({}, { meta: "m" }),
      mergeReviewedFingerprint({ meta: "m" }, { patchHash: "p" }),
      mergeReviewedFingerprint({ meta: "m", patchHash: "p" }, { walkthroughHash: "w" }),
      mergeReviewedFingerprint({}, { meta: "m", patchHash: "p", walkthroughHash: "w" })
    ]);
  });
  test("does not mutate stored", () => {
    const stored = { meta: "m" };
    mergeReviewedFingerprint(stored, { patchHash: "p" });
    expect(stored);
  });
});
