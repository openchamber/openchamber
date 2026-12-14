import { describe, expect, test } from "nsh/test";

import { gitChangeDecorations } from "../../src/ui/code-mirror-editor/file-editor-support";
import { importCandidates, relativeImportAt, resolveRelativeImport } from "../../src/ui/code-mirror-editor/import-links";
import { findJsonSyntaxError } from "../../src/ui/code-mirror-editor/json-syntax";
import { diffLines } from "../../src/ui/code-mirror-editor/line-diff";

describe("file editor Git gutter", () => {
  test("an edited, an added and a deleted line are marked where the editor shows them", () => {
    const baseline = "a\nb\nc\nd\ne";
    const current = "a\nB\nc\nnew\nd";
    expect(diffLines(baseline, current)).toEqual([
      { kind: "modified", line: 1, count: 1 },
      { kind: "added", line: 3, count: 1 },
      { kind: "deleted", line: 5, count: 0 },
    ]);
    const marks = gitChangeDecorations(baseline, current).map((mark) => [mark.range.start, mark.range.end, mark.gutter?.class]);
    expect(marks).toEqual([
      [{ line: 1, column: 0 }, { line: 1, column: 1 }, "bg-status-info"],
      [{ line: 3, column: 0 }, { line: 3, column: 3 }, "bg-status-success"],
      [{ line: 4, column: 1 }, { line: 4, column: 1 }, "bg-status-error"],
    ]);
  });

  test("a new file is all added and an emptied one all deleted", () => {
    expect(diffLines("", "hello\nworld")).toEqual([{ kind: "added", line: 0, count: 2 }]);
    expect(diffLines("hello", "")).toEqual([{ kind: "deleted", line: 0, count: 0 }]);
  });

  test("an unchanged file has no marks", () => {
    expect(gitChangeDecorations("same\n", "same\n")).toEqual([]);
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
