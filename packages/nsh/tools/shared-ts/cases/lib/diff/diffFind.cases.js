import { describe, expect, test } from "bun:test";
import { findMatchesInFileDiff } from "@/lib/diff/diffFind";
const diff = (value) => value;
const basic = diff({
  deletionLines: [`const foo = 1;
`, `let Foo = foo;
`, `return foo
`, `tail foo\r
`],
  additionLines: [`const foo = 1;
`, `let bar = FOO + foo;
`, `foo.foo.foo
`, `return foo
`, `tail foo\r
`],
  hunks: [
    {
      additionStart: 10,
      deletionStart: 12,
      hunkContent: [
        { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
        { type: "change", deletions: 1, deletionLineIndex: 1, additions: 2, additionLineIndex: 1 },
        { type: "context", lines: 2, deletionLineIndex: 2, additionLineIndex: 3 }
      ]
    }
  ]
});

describe("findMatchesInFileDiff", () => {
  test("empty query", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "", { layout: "inline" }));
  });
  test("inline, case-insensitive by default", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "foo", { layout: "inline" }));
  });
  test("side-by-side adds context deletions", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "foo", { layout: "side-by-side" }));
  });
  test("case-sensitive", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "Foo", { layout: "side-by-side", caseSensitive: true }));
    expect(findMatchesInFileDiff(basic, "a.ts", "FOO", { layout: "inline", caseSensitive: true }));
  });
  test("explicit case-insensitive", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "FOO", { layout: "inline", caseSensitive: false }));
  });
  test("regexp specials are literal", () => {
    const d = diff({
      deletionLines: [`a.b a+b (x) [y] {z} $1 ^ | \\ ?*
`],
      additionLines: [`axb a.b
`],
      hunks: [{ additionStart: 1, deletionStart: 1, hunkContent: [{ type: "change", deletions: 1, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 }] }]
    });
    for (const query of [".", "a.b", "a+b", "(x)", "[y]", "{z}", "$1", "^", "|", "\\", "?*"]) {
      expect([query, findMatchesInFileDiff(d, "s.txt", query, { layout: "inline" })]);
    }
  });
  test("no match", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", "zzz", { layout: "side-by-side" }));
  });
  test("line newline is not matched", () => {
    expect(findMatchesInFileDiff(basic, "a.ts", `
`, { layout: "inline" }));
    expect(findMatchesInFileDiff(basic, "a.ts", "foo\r", { layout: "inline" }));
  });
  test("line number below one is skipped", () => {
    const d = diff({
      deletionLines: [],
      additionLines: [`new foo
`, `second foo
`],
      hunks: [{ additionStart: 1, deletionStart: 0, hunkContent: [{ type: "change", deletions: 0, deletionLineIndex: 0, additions: 2, additionLineIndex: 0 }] }]
    });
    expect(findMatchesInFileDiff(d, "new.ts", "foo", { layout: "side-by-side" }));
    const deleted = diff({
      deletionLines: [`gone foo
`],
      additionLines: [],
      hunks: [{ additionStart: 0, deletionStart: 1, hunkContent: [{ type: "change", deletions: 1, deletionLineIndex: 0, additions: 0, additionLineIndex: 0 }] }]
    });
    expect(findMatchesInFileDiff(deleted, "gone.ts", "foo", { layout: "inline" }));
    const zeroContext = diff({
      deletionLines: [`foo
`],
      additionLines: [`foo
`],
      hunks: [{ additionStart: 0, deletionStart: 0, hunkContent: [{ type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 }] }]
    });
    expect(findMatchesInFileDiff(zeroContext, "z.ts", "foo", { layout: "side-by-side" }));
  });
  test("several hunks", () => {
    const d = diff({
      deletionLines: [`one x
`, `two
`, `three x
`, `four
`],
      additionLines: [`one x
`, `TWO x
`, `three x
`, `four x
`],
      hunks: [
        { additionStart: 3, deletionStart: 3, hunkContent: [
          { type: "context", lines: 1, deletionLineIndex: 0, additionLineIndex: 0 },
          { type: "change", deletions: 1, deletionLineIndex: 1, additions: 1, additionLineIndex: 1 }
        ] },
        { additionStart: 40, deletionStart: 38, hunkContent: [
          { type: "context", lines: 1, deletionLineIndex: 2, additionLineIndex: 2 },
          { type: "change", deletions: 1, deletionLineIndex: 3, additions: 1, additionLineIndex: 3 }
        ] }
      ]
    });
    expect(findMatchesInFileDiff(d, "m.ts", "x", { layout: "side-by-side" }));
    expect(findMatchesInFileDiff(d, "m.ts", "X", { layout: "inline", caseSensitive: true }));
  });
  test("unicode and emoji", () => {
    const d = diff({
      deletionLines: [`Привіт світ \uD83C\uDF0D\uD83C\uDF0D
`],
      additionLines: [`ПРИВІТ \uD83C\uDF0D ß straße
`],
      hunks: [{ additionStart: 1, deletionStart: 1, hunkContent: [{ type: "change", deletions: 1, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 }] }]
    });
    expect(findMatchesInFileDiff(d, "u.txt", "привіт", { layout: "inline" }));
    expect(findMatchesInFileDiff(d, "u.txt", "\uD83C\uDF0D", { layout: "inline" }));
    expect(findMatchesInFileDiff(d, "u.txt", "SS", { layout: "inline" }));
  });
  test("overlapping occurrences", () => {
    const d = diff({
      deletionLines: [],
      additionLines: [`aaaaa
`],
      hunks: [{ additionStart: 1, deletionStart: 1, hunkContent: [{ type: "change", deletions: 0, deletionLineIndex: 0, additions: 1, additionLineIndex: 0 }] }]
    });
    expect(findMatchesInFileDiff(d, "a", "aa", { layout: "inline" }));
  });
  test("no hunks", () => {
    expect(findMatchesInFileDiff(diff({ deletionLines: [], additionLines: [], hunks: [] }), "e", "x", { layout: "inline" }));
  });
});
