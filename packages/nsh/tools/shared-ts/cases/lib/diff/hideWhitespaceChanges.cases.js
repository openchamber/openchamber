import { describe, expect, test } from "bun:test";
import { hideWhitespaceChanges } from "@/lib/diff/hideWhitespaceChanges";
const hunk = (opts) => {
  let context = 0;
  let additions = 0;
  let deletions = 0;
  for (const block of opts.blocks) {
    if (block.type === "context")
      context += block.lines;
    else {
      additions += block.additions;
      deletions += block.deletions;
    }
  }
  return {
    collapsedBefore: 0,
    additionStart: opts.additionStart,
    additionCount: context + additions,
    additionLines: additions,
    additionLineIndex: opts.additionLineIndex,
    deletionStart: opts.deletionStart,
    deletionCount: context + deletions,
    deletionLines: deletions,
    deletionLineIndex: opts.deletionLineIndex,
    hunkContent: opts.blocks,
    hunkContext: opts.hunkContext,
    hunkSpecs: "",
    splitLineStart: 0,
    splitLineCount: 0,
    unifiedLineStart: 0,
    unifiedLineCount: 0,
    noEOFCRDeletions: opts.noEOFCRDeletions ?? false,
    noEOFCRAdditions: opts.noEOFCRAdditions ?? false
  };
};
const file = (deletionLines, additionLines, hunks, extra = {}) => ({
  name: "a.ts",
  type: "change",
  deletionLines,
  additionLines,
  hunks,
  splitLineCount: 0,
  unifiedLineCount: 0,
  isPartial: false,
  cacheKey: "key-1",
  ...extra
});
const lines = (prefix, count) => Array.from({ length: count }, (_, i) => `${prefix}${i}
`);

describe("hideWhitespaceChanges", () => {
  test("pure addition stays as is", () => {
    const d = file([], [`a
`, `b
`], [hunk({ deletionStart: 0, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 0, deletionLineIndex: 0, additions: 2, additionLineIndex: 0 }
    ] })]);
    const result = hideWhitespaceChanges(d);
    expect(result === d);
    expect(result);
  });
  test("real change keeps the original object", () => {
    const d = file([`a
`, `x
`, `c
`], [`a
`, `y
`, `c
`], [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
      { type: "change", deletions: 1, deletionLineIndex: 1, additions: 1, additionLineIndex: 1 },
      { type: "context", lines: 1, deletionLineIndex: 2, additionLineIndex: 2 }
    ] })]);
    const result = hideWhitespaceChanges(d);
    expect(result === d);
  });
  test("whitespace-only change disappears", () => {
    const d = file([`a
`, `  b
`, `c
`], [`a
`, `b  
`, `c
`], [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, hunkContext: "function f()", blocks: [
      { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
      { type: "change", deletions: 1, deletionLineIndex: 1, additions: 1, additionLineIndex: 1 },
      { type: "context", lines: 1, deletionLineIndex: 2, additionLineIndex: 2 }
    ] })]);
    const result = hideWhitespaceChanges(d);
    expect(result === d);
    expect(result);
  });
  test("result is cached per input", () => {
    const d = file([`	x
`], [`x
`], [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 1, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 }
    ] })]);
    const first = hideWhitespaceChanges(d);
    expect(hideWhitespaceChanges(d) === first);
    expect(first);
  });
  test("mixed whitespace and real changes", () => {
    const deletionLines = [`ctx0
`, `if (a) {
`, `  call();
`, `old();
`, `}
`, `ctx1
`];
    const additionLines = [`ctx0
`, `if (a){
`, `    call();
`, `fresh();
`, `extra();
`, `}
`, `ctx1
`];
    const d = file(deletionLines, additionLines, [hunk({ deletionStart: 5, additionStart: 5, deletionLineIndex: 0, additionLineIndex: 0, hunkContext: "class A", noEOFCRAdditions: true, blocks: [
      { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
      { type: "change", deletions: 4, deletionLineIndex: 1, additions: 5, additionLineIndex: 1 },
      { type: "context", lines: 1, deletionLineIndex: 5, additionLineIndex: 6 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("long equal run splits one hunk in two", () => {
    const same = lines("same", 10);
    const deletionLines = [`first
`, ...same.map((l) => `  ${l}`), `last
`];
    const additionLines = [`FIRST
`, ...same, `LAST
`];
    const d = file(deletionLines, additionLines, [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, noEOFCRDeletions: true, noEOFCRAdditions: true, blocks: [
      { type: "change", deletions: 12, deletionLineIndex: 0, additions: 12, additionLineIndex: 0 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("short equal run keeps one hunk", () => {
    const deletionLines = [`a
`, ` b
`, ` c
`, `d
`];
    const additionLines = [`A
`, `b
`, `c
`, `D
`];
    const d = file(deletionLines, additionLines, [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 4, deletionLineIndex: 0, additions: 4, additionLineIndex: 0 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("leading context longer than three lines is trimmed", () => {
    const ctx = lines("ctx", 6);
    const deletionLines = [...ctx, `x 
`, `real-old
`, ...lines("after", 5)];
    const additionLines = [...ctx, `x
`, `real-new
`, ...lines("after", 5)];
    const d = file(deletionLines, additionLines, [hunk({ deletionStart: 20, additionStart: 22, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "context", lines: 6, deletionLineIndex: 0, additionLineIndex: 0 },
      { type: "change", deletions: 2, deletionLineIndex: 6, additions: 2, additionLineIndex: 6 },
      { type: "context", lines: 5, deletionLineIndex: 8, additionLineIndex: 8 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("two hunks, one whitespace-only", () => {
    const deletionLines = [`a
`, ` b
`, `c
`, `x
`, `old
`, `y
`];
    const additionLines = [`a
`, `b
`, `c
`, `x
`, `new
`, `y
`];
    const d = file(deletionLines, additionLines, [
      hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
        { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
        { type: "change", deletions: 1, deletionLineIndex: 1, additions: 1, additionLineIndex: 1 },
        { type: "context", lines: 1, deletionLineIndex: 2, additionLineIndex: 2 }
      ] }),
      hunk({ deletionStart: 30, additionStart: 30, deletionLineIndex: 3, additionLineIndex: 3, hunkContext: "second", blocks: [
        { type: "context", lines: 1, deletionLineIndex: 3, additionLineIndex: 3 },
        { type: "change", deletions: 1, deletionLineIndex: 4, additions: 1, additionLineIndex: 4 },
        { type: "context", lines: 1, deletionLineIndex: 5, additionLineIndex: 5 }
      ] })
    ], { cacheKey: undefined });
    expect(hideWhitespaceChanges(d));
  });
  test("partial diff compacts lines", () => {
    const deletionLines = [`pad
`, `pad
`, `a
`, ` b
`, `real
`, `c
`];
    const additionLines = [`pad
`, `a
`, `b
`, `REAL
`, `c
`];
    const d = file(deletionLines, additionLines, [hunk({ deletionStart: 10, additionStart: 9, deletionLineIndex: 2, additionLineIndex: 1, blocks: [
      { type: "context", lines: 1, deletionLineIndex: 2, additionLineIndex: 1 },
      { type: "change", deletions: 2, deletionLineIndex: 3, additions: 2, additionLineIndex: 2 },
      { type: "context", lines: 1, deletionLineIndex: 5, additionLineIndex: 4 }
    ] })], { isPartial: true });
    expect(hideWhitespaceChanges(d));
  });
  test("blank lines and tabs only", () => {
    const d = file([`
`, `	
`, `x
`], [`  
`, `x
`], [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 3, deletionLineIndex: 0, additions: 2, additionLineIndex: 0 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("reordered lines use the alignment", () => {
    const d = file([`a
`, `b
`, `c
`, `d
`], [`b 
`, `a
`, `d
`, ` c
`], [hunk({ deletionStart: 1, additionStart: 1, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 4, deletionLineIndex: 0, additions: 4, additionLineIndex: 0 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
  test("empty file diff", () => {
    const d = file([], [], []);
    expect(hideWhitespaceChanges(d) === d);
  });
  test("whole file deleted whitespace-equal to empty addition side", () => {
    const d = file([`   
`], [`
`], [hunk({ deletionStart: 1, additionStart: 0, deletionLineIndex: 0, additionLineIndex: 0, blocks: [
      { type: "change", deletions: 1, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 }
    ] })]);
    expect(hideWhitespaceChanges(d));
  });
});
