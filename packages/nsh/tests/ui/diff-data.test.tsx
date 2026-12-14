import { describe, expect, test } from "nsh/test";

import { LARGE_DIFF_CHANGED_LINES } from "@/components/views/diffView/diffContextLines";
import type { GitStatus } from "@/lib/api/types";

import {
  EMPTY_COMPARISON_DIFF,
  LARGE_PATCH_CHARS,
  comparisonResultDiffData,
  countPatchChangedLines,
  createComparisonDiffFromPatch,
  createComparisonDiffFromVersions,
  createTextDiffDataFromPatch,
  diffDataToFileDiff,
  findPayloadRevision,
  getFirstChangedModifiedLine,
  isFindRevealFor,
  isNewStatusFile,
  isStagedStatusFile,
  isWorkingStatusFile,
  keepSameDiff,
  patchShowsLine,
  toAbsolutePath,
  toNestedFileEntries,
  toWorkingFileEntry,
} from "../../src/ui/diff-data";
import { diffDataStates } from "../../src/ui/diff-data.states";
import { diffRows } from "../../src/ui/pierre-diff-viewer.model";
import reactDark from "../../units/diff-data/react.dark.layout.json";
import reactLight from "../../units/diff-data/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const PATH = "src/a.ts";
const patchOf = (lines: string[]) => [
  "diff --git a/src/a.ts b/src/a.ts",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  `@@ -1,${lines.length} +1,${lines.length} @@`,
  ...lines,
  "",
].join("\n");

const submodule = {
  headCommit: "abc",
  indexCommit: "abc",
  worktreeCommit: "def",
  hasTrackedChanges: false,
  hasUntrackedFiles: false,
  hasConflict: false,
};

describe("formatDiffTotals", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every totals state with the React height, fill and text (${scheme})`, async () => {
      const app = await openUnit("diff-data", { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      const texts = app.texts();
      for (const { id, text, caption, direction } of diffDataStates) {
        const expected = nodes.find((node) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) continue;

        const selector = `id:${id}`;
        const row = app.layout(selector);
        const height = row?.height ?? (text === null ? 0 : null);
        expect({ id, height, fill: app.viewStyle(selector)?.backgroundColor ?? null })
          .toEqual({ id, height: expected.bounds.height, fill: expected.background });
        expect(expected.text).toBe(text);
        if (text) {
          expect(expected.bounds.height).toBeGreaterThan(0);
          const totals = app.layout(`${selector} >> text:${text}`);
          expect(totals).not.toBeNull();
          if (direction === "rtl" && totals && row) expect(totals.x).toBeGreaterThan(row.x + row.width / 2);
        } else {
          expect(expected.bounds.height).toBe(0);
        }
        if (caption) {
          const label = nodes.find((node) => node.testID === `${id}-caption`);
          expect(label?.text).toBeTruthy();
          expect(texts).toContain(label?.text);
        }
      }
      expect(texts).toEqual(nodes.flatMap((node) => node.text ? [node.text] : []));
    });
  }
});

describe("diff data", () => {
  test("counts changes past the first hunk and excludes file headers", () => {
    expect(countPatchChangedLines(patchOf(["+added", "-removed", " context", "--- removed dashes"]))).toBe(3);
    expect(countPatchChangedLines("@@ -1 +1 @@\n-a\n+b")).toBe(2);
    expect(countPatchChangedLines("diff --git a/x b/x\nBinary files differ\n")).toBe(0);
  });

  test("keeps the original object for an equivalent refresh only", () => {
    const read = (lines: string[], mode: "patch" | "full" = "patch") =>
      createTextDiffDataFromPatch(PATH, patchOf(lines), mode);
    const shown = read(["-a", "+b"]);
    expect(keepSameDiff(shown, read(["-a", "+b"]))).toBe(shown);
    const changed = read(["-a", "+c"]);
    expect(keepSameDiff(shown, changed)).toBe(changed);
    const full = read(["-a", "+b"], "full");
    expect(keepSameDiff(shown, full)).toBe(full);
    const moved = { ...read(["-a", "+b"]), submodule };
    expect(keepSameDiff(shown, moved)).toBe(moved);
    expect(keepSameDiff(null, shown)).toBe(shown);
  });

  test("a patch reaches the drawn lines with the file's own line numbers and no line breaks", () => {
    const patch = [
      "diff --git a/src/a.ts b/src/a.ts", "--- a/src/a.ts", "+++ b/src/a.ts",
      "@@ -10,3 +10,4 @@", " ten", "-eleven", "+eleven changed", "+unrelated", " twelve",
      "@@ -40,2 +41,2 @@ scope", " forty", "-old", "+new", "",
    ].join("\n");
    for (const mode of ["patch", "full"] as const) {
      const data = createTextDiffDataFromPatch(PATH, patch, mode);
      expect(data).toMatchObject({ original: "", modified: "", patch, contextMode: mode });
      if (!data.fileDiff) throw new Error("the patch was not read");
      const rows = diffRows(data.fileDiff, false, new Set(), false);
      expect(rows.flatMap((row) => row.kind === "line" ? [[row.cell.side, row.cell.oldNumber, row.cell.newNumber, row.cell.text]] : [])).toEqual([
        ["context", 10, 10, "ten"], ["deletions", 11, undefined, "eleven"], ["additions", undefined, 11, "eleven changed"],
        ["additions", undefined, 12, "unrelated"], ["context", 12, 13, "twelve"],
        ["context", 40, 41, "forty"], ["deletions", 41, undefined, "old"], ["additions", undefined, 42, "new"],
      ]);
      const pairs = diffRows(data.fileDiff, true, new Set(), false);
      expect(pairs.some((row) => row.kind === "pair" && row.left?.text === "old" && row.right?.text === "new")).toBe(true);
    }
  });

  test("a whole-file patch hides the lines far from a change and opens them in place", () => {
    const lines = Array.from({ length: 20 }, (_, index) => ` line ${index + 1}`);
    const patch = [
      "diff --git a/src/a.ts b/src/a.ts", "--- a/src/a.ts", "+++ b/src/a.ts", "@@ -1,21 +1,21 @@",
      ...lines.slice(0, 10), "-before", "+after", ...lines.slice(10), "",
    ].join("\n");
    const { fileDiff } = createTextDiffDataFromPatch(PATH, patch, "full");
    if (!fileDiff) throw new Error("the patch was not read");
    expect(fileDiff.isPartial).toBe(false);
    const rows = diffRows(fileDiff, false, new Set(), false);
    expect(rows[0]).toMatchObject({ kind: "gap", hidden: 7 });
    expect(rows[rows.length - 1]).toMatchObject({ kind: "trailing", hidden: 7 });
    const opened = diffRows(fileDiff, false, new Set([0]), true);
    expect(opened[0]).toMatchObject({ kind: "line", cell: { oldNumber: 1, newNumber: 1, text: "line 1" } });
    expect(opened[opened.length - 1]).toMatchObject({ kind: "line", cell: { oldNumber: 21, newNumber: 21, text: "line 20" } });
  });

  test("added, deleted and renamed files read as React reads them", () => {
    const added = createTextDiffDataFromPatch(PATH, "diff --git a/src/a.ts b/src/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/a.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n", "patch").fileDiff;
    expect(added).toMatchObject({ type: "new", additionLines: ["one\n", "two\n"], deletionLines: [] });
    const removedPatch = "diff --git a/src/a.ts b/src/a.ts\ndeleted file mode 100644\n--- a/src/a.ts\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-one\n-two\n";
    for (const mode of ["patch", "full"] as const) {
      const removed = createTextDiffDataFromPatch(PATH, removedPatch, mode).fileDiff;
      if (!removed) throw new Error("the patch was not read");
      expect(diffRows(removed, false, new Set(), false).map((row) => row.kind === "line" ? row.cell.text : row.kind)).toEqual(["one", "two"]);
    }
    const renamed = createTextDiffDataFromPatch(PATH, "diff --git a/src/old.ts b/src/a.ts\nsimilarity index 100%\nrename from src/old.ts\nrename to src/a.ts\n", "patch");
    expect(renamed.fileDiff?.hunks).toEqual([]);
  });

  test("keeps binary patches ready without reading lines, however large", () => {
    const listed = "diff --git a/a.bin b/a.bin\nindex 1..2 100644\nBinary files a/a.bin and b/a.bin differ\n";
    expect(createTextDiffDataFromPatch("a.bin", listed, "patch")).toEqual({ original: "", modified: "", isBinary: true, patch: listed, contextMode: "patch" });
    const binary = `GIT binary patch\n${"x".repeat(LARGE_PATCH_CHARS)}`;
    expect(createComparisonDiffFromPatch(PATH, binary, "full")).toEqual({
      status: "ready", data: { original: "", modified: "", isBinary: true, patch: binary, contextMode: "full" },
    });
  });

  test("a patch over the changed-line limit waits, and has its lines once it is rendered anyway", () => {
    const changedLines = LARGE_DIFF_CHANGED_LINES + 1;
    const patch = `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -0,0 +1,${changedLines} @@\n${Array.from({ length: changedLines }, (_, index) => `+line ${index}\n`).join("")}`;
    const result = createComparisonDiffFromPatch(PATH, patch, "patch");
    expect(result).toEqual({ status: "large", patch, changedLines });
    expect(comparisonResultDiffData(PATH, result)?.fileDiff?.additionLines.length).toBe(changedLines);
    expect(createComparisonDiffFromPatch(PATH, patch, "full").status).toBe("ready");
    expect(comparisonResultDiffData(PATH, EMPTY_COMPARISON_DIFF)).toBeNull();
    expect(comparisonResultDiffData(PATH, { status: "error", message: "Failed" })).toBeNull();
  });

  test("defers by character limit for both patch modes, including one very long line", () => {
    const longLine = patchOf([`+${"x".repeat(LARGE_PATCH_CHARS)}`]);
    expect(createComparisonDiffFromPatch(PATH, longLine, "patch")).toEqual({ status: "large", patch: longLine, changedLines: 1 });
    expect(createComparisonDiffFromPatch(PATH, longLine, "full")).toEqual({ status: "large", patch: longLine, changedLines: 1, contextMode: "full" });
  });

  test("whole files compare by their contents, and oversized ones wait with both kept", () => {
    const small = createComparisonDiffFromVersions(PATH, "a\n", "b\n", 0);
    expect(small).toMatchObject({ status: "ready", data: { original: "a\n", modified: "b\n", contextMode: "full" } });
    if (small.status === "ready") {
      expect(small.data.fileDiff?.hunks.length).toBe(1);
      expect(comparisonResultDiffData(PATH, small)).toBe(small.data);
    }
    const original = "x".repeat(LARGE_PATCH_CHARS);
    const modified = `${original}y`;
    expect(createComparisonDiffFromVersions(PATH, original, modified, 0)).toEqual({
      status: "large", patch: "", changedLines: 0, contextMode: "full", versions: { original, modified },
    });
    expect(comparisonResultDiffData(PATH, { status: "large", patch: "", changedLines: 1, contextMode: "full", versions: { original: "a\n", modified: "b\n" } })?.fileDiff?.hunks.length).toBe(1);
  });

  test("reads each side from hunk headers with explicit or implicit counts", () => {
    const patch = "@@ -10,5 +12,6 @@\n ctx\n@@ -40 +43 @@\n-a\n+b\n";
    expect(patchShowsLine(patch, 12, "additions")).toBe(true);
    expect(patchShowsLine(patch, 17, "additions")).toBe(true);
    expect(patchShowsLine(patch, 18, "additions")).toBe(false);
    expect(patchShowsLine(patch, 14, "deletions")).toBe(true);
    expect(patchShowsLine(patch, 15, "deletions")).toBe(false);
    expect(patchShowsLine(patch, 43, "additions")).toBe(true);
    expect(patchShowsLine(patch, 44, "additions")).toBe(false);
    expect(patchShowsLine(patch, 40, "deletions")).toBe(true);
    expect(patchShowsLine("@@ -0,0 +1 @@\n+b\n", 0, "deletions")).toBe(false);
  });

  test("uses stored file metadata before falling back to full contents", () => {
    const text = { original: "old\n", modified: "new\n" };
    const stored = createTextDiffDataFromPatch(PATH, patchOf(["-a", "+b"]), "patch").fileDiff;
    expect(diffDataToFileDiff(PATH, { original: "", modified: "" })).toBeNull();
    expect(diffDataToFileDiff(PATH, { ...text, isBinary: true, fileDiff: stored })).toBeNull();
    expect(diffDataToFileDiff(PATH, { ...text, submodule })).toBeNull();
    expect(diffDataToFileDiff(PATH, { ...text, fileDiff: stored })).toBe(stored);
    expect(diffDataToFileDiff(PATH, text)?.hunks.length).toBe(1);
  });

  test("classifies status codes and maps scoped and nested file counts", () => {
    const staged = { path: "z.ts", previousPath: "old.ts", index: "R", working_dir: " " };
    const untracked = { path: "a.ts", index: "?", working_dir: "" };
    const unstaged = { path: "b.ts", index: " ", working_dir: "A" };
    const status: GitStatus = {
      current: "main", tracking: null, ahead: 0, behind: 0, isClean: false,
      files: [staged, unstaged, untracked],
      diffStats: {
        staged: { [staged.path]: { insertions: 1, deletions: 2 } },
        working: { [staged.path]: { insertions: 3, deletions: 4 } },
      },
    };
    expect([isStagedStatusFile(staged), isWorkingStatusFile(staged), isNewStatusFile(staged)]).toEqual([true, false, false]);
    expect([isStagedStatusFile(untracked), isWorkingStatusFile(untracked), isNewStatusFile(untracked)]).toEqual([false, true, true]);
    expect([isStagedStatusFile(unstaged), isWorkingStatusFile(unstaged), isNewStatusFile(unstaged)]).toEqual([false, true, true]);
    expect(toWorkingFileEntry(staged, "working", status.diffStats)).toEqual({ ...staged, insertions: 3, deletions: 4, isNew: false });
    expect(toWorkingFileEntry(untracked, "staged", undefined)).toEqual({ ...untracked, insertions: 0, deletions: 0, isNew: true });
    expect(toNestedFileEntries(status)).toEqual([
      { ...untracked, insertions: 0, deletions: 0, isNew: true },
      { ...unstaged, insertions: 0, deletions: 0, isNew: true },
      { ...staged, insertions: 4, deletions: 6, isNew: false },
    ]);
  });

  test("resolves paths and find targets without matching adjacent file names", () => {
    expect(toAbsolutePath("C:\\repo\\src", "..\\a.ts")).toBe("C:/repo/a.ts");
    expect(getFirstChangedModifiedLine("a\nb", "a\nc")).toBe(2);
    expect(getFirstChangedModifiedLine("a\nb", "a\nb\nc")).toBe(3);
    expect(getFirstChangedModifiedLine("a\nb", "a")).toBe(1);
    expect(getFirstChangedModifiedLine("a", "a")).toBe(1);
    expect(isFindRevealFor(PATH, PATH)).toBe(true);
    expect(isFindRevealFor("src/", PATH)).toBe(true);
    expect(isFindRevealFor("src", PATH)).toBe(false);
    expect(isFindRevealFor(PATH, `${PATH}.bak`)).toBe(false);
    const payload = { original: "a", modified: "b" };
    const revision = findPayloadRevision(payload);
    expect(findPayloadRevision(payload)).toBe(revision);
    expect(findPayloadRevision({ ...payload })).not.toBe(revision);
    expect(findPayloadRevision(undefined)).toBe("absent");
  });
});
