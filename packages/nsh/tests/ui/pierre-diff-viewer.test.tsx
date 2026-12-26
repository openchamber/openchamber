import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  appliedExpansion,
  diffFiles,
  diffPatch,
  diffViewSource,
  fileLines,
  gutterDigits,
  hoveredAnchor,
  hunkActionChanges,
  isOneSided,
  lineAnnotations,
  lineMap,
  sameSource,
  trailingExpandLine,
  viewLines,
} from "../../src/ui/pierre-diff-viewer.model";
import type { FileDiffMetadata, ViewBounds, ViewChange } from "../../src/ui/pierre-diff-viewer.model";
import { pierreDiffViewerStates } from "../../src/ui/pierre-diff-viewer.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/pierre-diff-viewer/react.dark.layout.json";
import reactLight from "../../units/pierre-diff-viewer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...pierreDiffViewerStates];

describe("PierreDiffViewer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pierre-diff-viewer", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("the line diff finds the changed lines and keeps React's four lines of context", () => {
    // Pierre's parseDiffFromFile uses jsdiff's createTwoFilesPatch default context, 4 lines.
    const diff = diffFiles("a.txt", "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n", "a\nb\nc\nd\ne\nF\ng\nh\ni\nj\n");
    expect(diff.hunks.length).toBe(1);
    const hunk = diff.hunks[0];
    expect({ start: hunk?.additionStart, count: hunk?.additionCount, collapsed: hunk?.collapsedBefore }).toEqual({ start: 2, count: 9, collapsed: 1 });
    expect(hunk?.hunkSpecs).toBe("@@ -2,9 +2,9 @@");
  });

  test("the number column is four digits wide until a line number needs five, while DiffView makes room for the line after the last", () => {
    const digits = (count: number) => gutterDigits(diffViewSource("", "line\n".repeat(count), undefined, false));
    expect([7, 98, 99, 300, 9999, 10000].map(digits)).toEqual([
      { digits: 2, column: 4 }, { digits: 2, column: 4 }, { digits: 3, column: 4 },
      { digits: 3, column: 4 }, { digits: 5, column: 4 }, { digits: 5, column: 5 },
    ]);
  });

  test("identical files make no hunks, and far apart changes make two", () => {
    expect(diffFiles("a", "x\ny\n", "x\ny\n").hunks.length).toBe(0);
    const before = Array.from({ length: 30 }, (_, index) => `line ${index}`).join("\n");
    const after = before.replace("line 2\n", "LINE 2\n").replace("line 27", "LINE 27");
    expect(diffFiles("a", before, after).hunks.length).toBe(2);
  });

  test("a collapsed gap expands in place when pressed", async () => {
    const app = await openUnit("pierre-diff-viewer");
    const gap = app.accessibility("id:pierre-diff-viewer-gaps-gap-0");
    expect(gap?.role).toBe("button");
    await app.press("id:pierre-diff-viewer-gaps-gap-0");
    await app.waitUntil(() => app.count("id:pierre-diff-viewer-gaps-gap-0") === 0);
  });

  test("scrollToLine reveals a line hidden below the last hunk, and still works after it", async () => {
    const app = await openUnit("pierre-diff-viewer");
    for (const line of [20, 30, 35]) await app.waitUntil(() => probeCount(app, `scrolled:gaps:${line}`) === 1);
    expect(app.count("id:pierre-diff-viewer-gaps-gap-1")).toBe(0);
  });

  test("whitespace-only changes say so when whitespace is hidden", async () => {
    const app = await openUnit("pierre-diff-viewer");
    expect(app.texts()).toContain("Only whitespace changed in this file.");
  });

  test("hidden whitespace keeps the real changes of a file that has both", async () => {
    const app = await openUnit("pierre-diff-viewer");
    expect(app.count("id:pierre-diff-viewer-whitespace-mixed-lines")).toBe(1);
    expect(app.count("id:pierre-diff-viewer-whitespace-mixed >> text:Only whitespace changed in this file.")).toBe(0);
  });

  test("identical files draw no changed line and no whitespace message", async () => {
    const app = await openUnit("pierre-diff-viewer");
    expect(diffFiles("example.ts", states[0]?.original ?? "", states[0]?.original ?? "").hunks.length).toBe(0);
    expect(app.count("id:pierre-diff-viewer-identical >> text:Only whitespace changed in this file.")).toBe(0);
  });

  test("a hunk action sits at its anchor, shows on hover and runs on press", async () => {
    const app = await openUnit("pierre-diff-viewer");
    const action = "id:pierre-diff-viewer-hunk-actions-hunk-action-0";
    expect(app.count(action)).toBe(1);
    expect(app.viewStyle(action)?.effectiveOpacity).toBe(0);
    await app.hover(action);
    await app.waitUntil(() => app.viewStyle(action)?.effectiveOpacity === 1);
    await app.press(action);
    expect(probeCount(app, "pierre-diff-viewer-hunk-actions:hunk-action:0")).toBe(1);
  });

  const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}\n`);
  const partial = (): FileDiffMetadata => {
    const hunk = (start: number, at: number) => ({
      collapsedBefore: start - 1, additionStart: start, additionCount: 7, additionLines: 1, additionLineIndex: at,
      deletionStart: start, deletionCount: 7, deletionLines: 1, deletionLineIndex: at,
      hunkContent: [
        { type: "context" as const, lines: 3, additionLineIndex: at, deletionLineIndex: at },
        { type: "change" as const, deletions: 1, deletionLineIndex: at + 3, additions: 1, additionLineIndex: at + 3 },
        { type: "context" as const, lines: 3, additionLineIndex: at + 4, deletionLineIndex: at + 4 },
      ],
      splitLineStart: 0, splitLineCount: 7, unifiedLineStart: 0, unifiedLineCount: 8, noEOFCRDeletions: false, noEOFCRAdditions: false,
    });
    return {
      name: "a.txt", type: "change", hunks: [hunk(10, 0), hunk(40, 7)], splitLineCount: 14, unifiedLineCount: 16, isPartial: true,
      deletionLines: lines(14), additionLines: lines(14).map((line, index) => (index === 3 || index === 10 ? line.toUpperCase() : line)),
    };
  };
  const partialChanges: ViewChange[] = [
    { index: 0, oldStart: 3, oldLines: 1, newStart: 3, newLines: 1 },
    { index: 1, oldStart: 10, oldLines: 1, newStart: 10, newLines: 1 },
  ];
  const box = (index: number, y: number, height: number): ViewBounds => ({ index, bounds: { origin: { y }, size: { height } } });

  test("a partial diff becomes a patch with the file's line numbers, a full one its two texts", () => {
    const patch = diffPatch(partial()).split("\n");
    expect(patch[0]).toBe("@@ -10,7 +10,7 @@");
    expect(patch.slice(4, 6)).toEqual(["-line 4", "+LINE 4"]);
    expect(patch[9]).toBe("@@ -40,7 +40,7 @@");
    expect(diffViewSource("", "", partial()).kind).toBe("patch");
    expect(diffViewSource("a\n", "b\n", undefined)).toEqual({ kind: "texts", oldValue: "a\n", newValue: "b\n", ignoreWhitespace: false, expandAll: false });
    expect(diffViewSource("", "", diffFiles("a", "x\ny\n", "x\nz\n"))).toEqual({ kind: "texts", oldValue: "x\ny\n", newValue: "x\nz\n", ignoreWhitespace: false, expandAll: true });
  });

  test("a patch says which side ends without a line break", () => {
    const diff = partial();
    const last = diff.hunks[1];
    if (last) Object.assign(last, { noEOFCRAdditions: true, noEOFCRDeletions: true });
    const patch = diffPatch(diff).trimEnd().split("\n");
    expect(patch.filter((line) => line.startsWith("\\")).length).toBe(1);
    expect(patch[patch.length - 1]).toBe("\\ No newline at end of file");
  });

  test("file line numbers map to the view's lines in a patch and in full texts", () => {
    const patch = lineMap(diffViewSource("", "", partial()));
    expect([patch.indexOf("additions", 10), patch.indexOf("additions", 43), patch.indexOf("additions", 30)]).toEqual([0, 10, null]);
    expect(patch.numberOf("deletions", 10)).toBe(43);
    const texts = lineMap(diffViewSource("a\nb\n", "a\n", undefined));
    expect([texts.indexOf("deletions", 2), texts.indexOf("additions", 2)]).toEqual([1, null]);
  });

  test("a hunk's actions sit on the change that holds its anchor and show while its lines are hovered", () => {
    const map = lineMap(diffViewSource("", "", partial()));
    const anchors = [
      { index: 0, side: "additions" as const, lineNumber: 13, span: { deletions: [10, 16] as const, additions: [10, 16] as const } },
      { index: 1, side: "additions" as const, lineNumber: 43, span: { deletions: [40, 46] as const, additions: [40, 46] as const } },
    ];
    expect([...hunkActionChanges(anchors, partialChanges, map)]).toEqual([[0, 0], [1, 1]]);
    const bounds = [box(0, 96, 48), box(1, 312, 48)];
    expect([30, 100, 200, 320, 600].map((y) => hoveredAnchor(anchors, partialChanges, bounds, map, y, 24))).toEqual([0, 0, 0, 1, null]);
  });

  test("a requested expansion opens the gap above its hunk or the end of the file", () => {
    const changes: ViewChange[] = [
      { index: 0, oldStart: 12, oldLines: 1, newStart: 12, newLines: 1 },
      { index: 1, oldStart: 42, oldLines: 1, newStart: 42, newLines: 1 },
    ];
    expect(appliedExpansion({ gap: "before-hunk", additionStart: 40, direction: "both" }, changes)).toEqual({ gap: 1, directions: ["up", "down"] });
    expect(appliedExpansion({ gap: "before-hunk", additionStart: 10, direction: "down" }, changes)).toEqual({ gap: 0, directions: ["up"] });
    expect(appliedExpansion({ gap: "after-last-hunk" }, changes)).toEqual({ gap: 2, directions: ["down"] });
  });

  test("a partial diff's last line carries Show lines below", () => {
    expect(trailingExpandLine(partial())).toEqual({ old: 13, new: 13 });
    expect(trailingExpandLine({ ...partial(), type: "new" })).toBe(null);
  });

  test("selected rows of a patch become the file's lines and back", () => {
    const map = lineMap(diffViewSource("", "", partial()));
    expect(fileLines({ side: "new", start: 8, end: 10 }, map)).toEqual({ start: 41, end: 43, side: "additions" });
    expect(viewLines({ start: 43, end: 41, side: "additions" }, map)).toEqual({ side: "new", start: 8, end: 10 });
    expect(viewLines({ start: 12, end: 13, side: "deletions" }, map)).toEqual({ side: "old", start: 2, end: 3 });
    expect([viewLines({ start: 20, end: 41 }, map), viewLines(null, map)]).toEqual([null, null]);
  });

  test("a comment sits under its line, and one on a line the patch does not show is left out", () => {
    const map = lineMap(diffViewSource("", "", partial()));
    expect(lineAnnotations([
      { id: "draft-a", side: "additions", lineNumber: 13 },
      { id: "draft-b", side: "deletions", lineNumber: 30 },
    ], map)).toEqual([{ id: "draft-a", side: "new", line: 3 }]);
  });

  test("the add button opens a comment on the hovered line, which is saved with that line", async () => {
    const app = await openUnit("pierre-diff-viewer", {}, { comments: "1" });
    await app.hover("id:diff-line:new:2");
    await app.waitUntil(() => app.count("id:pierre-diff-comments-add-comment") === 1);
    await app.press("id:pierre-diff-comments-add-comment");
    const field = "id:pierre-diff-comments-comment-new-comment-additions-2-2";
    await app.waitUntil(() => app.count(field) === 1);
    await app.type(`${field}-text-field`, "why?");
    expect(app.count(field)).toBe(1);
    const lineNumbers = 3 * 0.602 * 13;
    expect(app.layout(field)!.x - app.layout("id:diff-line:new:2")!.x).toBeGreaterThan(lineNumbers);
    await app.press(`${field}-save`);
    await app.waitUntil(() => probeCount(app, "comment:why?:2-2:additions") === 1);
    expect(app.count(field)).toBe(0);
  });

  test("switching files closes an unsaved diff comment even when both files share the same lines", async () => {
    const app = await openUnit("pierre-diff-viewer", {}, { comments: "1" });
    await app.hover("id:diff-line:new:2");
    await app.waitUntil(() => app.count("id:pierre-diff-comments-add-comment") === 1);
    await app.press("id:pierre-diff-comments-add-comment");
    const field = "id:pierre-diff-comments-comment-new-comment-additions-2-2";
    await app.waitFor(field);
    await app.type(`${field}-text-field`, "Only for this file");
    await app.press("id:switch-comment-file");
    await app.waitUntil(() => app.count(field) === 0);
    expect(probeCount(app, "comment:Only for this file:2-2:additions")).toBe(0);
  });

  test("marks both search hits in a line and distinguishes the current one", async () => {
    const app = await openUnit("pierre-diff-viewer", {}, { findMarks: "1" });
    await app.waitUntil(() => probeCount(app, "scrolled:gaps:20") === 1);
    const fill = (text: string) => app.spanStyle(`id:pierre-diff-viewer-gaps >> text:/${text}/`).backgroundColor;
    expect(fill("was")).not.toBe(fill("rewritten"));
    expect(fill("was")).not.toBe(fill("by the change"));
    expect(fill("rewritten")).not.toBe(fill("by the change"));
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`a changed line has one mark from its first change to its last, in React's strength, ${scheme}`, async () => {
      const tokens = theme.cssVars[scheme];
      const app = await openUnit("pierre-diff-viewer", { colorScheme: scheme });
      const word = (text: string) => app.spanStyle(`id:pierre-diff-viewer-nowrap >> text:/${text}/ >> nth=0`).backgroundColor ?? null;
      expect({ unchangedBetweenChanges: word("lineHeight"), before: word("settings") })
        .toEqual({ unchangedBetweenChanges: tokens["diff-word-deleted-bg"], before: null });
      for (const state of ["pierre-diff-viewer-unified", "pierre-diff-viewer-split"]) {
        for (const [line, fill] of [["old:1", "diff-gutter-deleted-bg"], ["new:1", "diff-gutter-added-bg"]] as const) {
          expect({ state, line, fill: app.viewStyle(`id:${state} >> id:diff-line:${line}`)?.backgroundColor }).toEqual({ state, line, fill: tokens[fill] });
        }
      }
    });
  }

  test("a new or deleted file keeps one column side by side", () => {
    const texts = (before: string, after: string) => isOneSided(diffViewSource(before, after, undefined));
    expect([texts("", "a\n"), texts("a\n", ""), texts("a\n", "b\n"), texts("", "")]).toEqual([true, true, false, false]);
    const typed = (type: FileDiffMetadata["type"]) => isOneSided(diffViewSource("", "", { ...partial(), type }));
    expect([typed("new"), typed("deleted"), typed("change")]).toEqual([true, true, false]);
  });

  test("the same content read again keeps the view's source, changed content does not", () => {
    expect(sameSource(diffViewSource("", "", partial()), diffViewSource("", "", partial()))).toBe(true);
    const changed = partial();
    changed.additionLines[3] = "other\n";
    expect(sameSource(diffViewSource("", "", partial()), diffViewSource("", "", changed))).toBe(false);
    expect(sameSource(diffViewSource("a\n", "b\n", undefined), diffViewSource("a\n", "c\n", undefined))).toBe(false);
  });
});
