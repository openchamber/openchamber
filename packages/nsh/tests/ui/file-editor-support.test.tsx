import { describe, expect, test } from "nsh/test";

import { gitChangeDecorations } from "../../src/ui/code-mirror-editor/file-editor-support";
import { mapHunk, revertHunkEdit } from "../../src/ui/code-mirror-editor/git-hunks";
import { importCandidates, relativeImportAt, resolveRelativeImport } from "../../src/ui/code-mirror-editor/import-links";
import { findJsonSyntaxError } from "../../src/ui/code-mirror-editor/json-syntax";
import { diffLines } from "../../src/ui/code-mirror-editor/line-diff";

describe("file editor Git gutter", () => {
  const COLORS = { added: "#00ff00", modified: "#0000ff", deleted: "#ff0000" };
  const marksOf = (baseline: string, current: string) => gitChangeDecorations(diffLines(baseline, current), current, COLORS)
    .map(({ range, gutter }) => [range.start.line, range.start.column, range.end.line, range.end.column, gutter?.style]);
  const revertAll = (baseline: string, current: string) => diffLines(baseline, current).reverse().reduce((text, hunk) => {
    const { range, text: original } = revertHunkEdit(text, hunk);
    const offset = ({ line, column }: typeof range.start) => text.split("\n").slice(0, line).reduce((sum, row) => sum + row.length + 1, 0) + column;
    return text.slice(0, offset(range.start)) + original + text.slice(offset(range.end));
  }, current);

  test("an edited, an added and a deleted line are marked where the editor shows them", () => {
    const baseline = "a\nb\nc\nd\ne\n";
    const current = "a\nB\nc\nnew\nd\n";
    expect(diffLines(baseline, current)).toEqual([
      { kind: "modified", line: 1, count: 1, original: "b\n" },
      { kind: "added", line: 3, count: 1, original: "" },
      { kind: "deleted", line: 5, count: 0, original: "e\n" },
    ]);
    expect(marksOf(baseline, current)).toEqual([
      [1, 0, 1, 1, { backgroundColor: COLORS.modified }],
      [3, 0, 3, 3, { backgroundColor: COLORS.added }],
      [4, 1, 4, 1, { backgroundColor: COLORS.deleted }],
    ]);
  });

  test("a new file is all added and an emptied one all deleted", () => {
    expect(diffLines("", "hello\nworld")).toEqual([{ kind: "added", line: 0, count: 2, original: "" }]);
    expect(diffLines("hello", "")).toEqual([{ kind: "deleted", line: 0, count: 0, original: "hello" }]);
  });

  test("an unchanged file has no marks", () => {
    expect(marksOf("same\n", "same\n")).toEqual([]);
  });

  test("among equal lines the last one is marked, as React does", () => {
    expect(diffLines("a\n\nb\nc\n", "a\n\n\nb\nd\n").map(({ kind, line }) => [kind, line])).toEqual([["added", 2], ["modified", 4]]);
    expect(diffLines("x\na\n\n\n", "y\na\n\n")).toEqual([
      { kind: "modified", line: 0, count: 1, original: "x\n" },
      { kind: "deleted", line: 3, count: 0, original: "\n" },
    ]);
  });

  test("reverting every change gives back the baseline, whatever the texts end with", () => {
    for (const [baseline, current] of [
      ["a\nb\nc\n", "a\nc\n"], ["a\nb\nc\n", "b\nc\n"], ["a\nb\n", ""], ["", "x\ny\n"], ["x\ny", "x\nz"], ["x\ny\n", "x\ny"], ["x", "x\n"],
      ["a\n\nb\n", "a\n"], ["1\n2\n3\n4\n5\n6\n", "1\nNEW\n2\n3x\n5\n6\nend\n"],
    ]) expect(revertAll(baseline, current)).toBe(baseline);
  });

  test("an open change follows the lines typed above, inside and below it", () => {
    const before = "a\nX\nY\nb\n";
    const [hunk] = diffLines("a\nx\ny\nb\n", before);
    const at = (after: string) => { const { line, count } = mapHunk(before, after, hunk); return [line, count]; };
    expect(at("new\na\nX\nY\nb\n")).toEqual([2, 2]);
    expect(at("a\nX\nnew\nY\nb\n")).toEqual([1, 3]);
    expect(at("a\nX\nY\nb\nnew\n")).toEqual([1, 2]);
  });
});

describe("file editor JSON check", () => {
  test("comments and trailing commas pass, as React reads JSONC", () => {
    expect(findJsonSyntaxError('{\n  // note\n  "a": [1, 2,],\n}\n')).toBe(null);
  });

  test("the first broken token is reported", () => {
    expect(findJsonSyntaxError('{"a": 1 "b": 2}')).toBe(8);
    expect(findJsonSyntaxError('[1, 2')).toBe(5);
  });
});

describe("file editor import links", () => {
  test("only a relative module string in an import is a link", () => {
    const text = 'import { x } from "./x";\nconst path = "./not-import";\n} from "../y";';
    expect(relativeImportAt(text, 20)?.specifier).toBe("./x");
    expect(relativeImportAt(text, 40)).toBe(null);
    expect(relativeImportAt(text, text.length - 4)?.specifier).toBe("../y");
  });

  test("a compiled extension resolves to its TypeScript source", async () => {
    expect(importCandidates("/p/src/a.ts", "./b.js").slice(0, 3)).toEqual(["/p/src/b.js", "/p/src/b.ts", "/p/src/b.tsx"]);
    const listing = new Map([["b.ts", false]]);
    const resolved = await resolveRelativeImport("/p/src/a.ts", "./b.js", async (directory) => (directory === "/p/src" ? listing : null));
    expect(resolved).toEqual({ status: "found", path: "/p/src/b.ts" });
  });
});
