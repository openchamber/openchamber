import { describe, expect, test } from "bun:test";
import { extractSelectedCode, isSameSelection } from "@/components/views/pierreDiff/diffSelection";
const range = (start, end, side) => ({ start, end, side });
const original = `o1
o2
o3
o4`;
const modified = `m1
m2
m3
m4
m5`;

describe("extractSelectedCode without file diff", () => {
  test("additions side", () => {
    expect(extractSelectedCode(original, modified, undefined, range(2, 4, "additions")));
  });
  test("deletions side", () => {
    expect(extractSelectedCode(original, modified, undefined, range(1, 2, "deletions")));
  });
  test("no side reads modified", () => {
    expect(extractSelectedCode(original, modified, undefined, range(1, 1)));
  });
  test("reversed range", () => {
    expect(extractSelectedCode(original, modified, undefined, range(4, 2, "additions")));
  });
  test("range past the end is clamped", () => {
    expect(extractSelectedCode(original, modified, undefined, range(3, 99, "deletions")));
  });
  test("start below 1 is clamped", () => {
    expect(extractSelectedCode(original, modified, undefined, range(-5, 1, "additions")));
  });
  test("start past the end", () => {
    expect(extractSelectedCode(original, modified, undefined, range(10, 12, "additions")));
  });
  test("empty text", () => {
    expect(extractSelectedCode("", "", undefined, range(1, 1, "additions")));
  });
  test("CRLF lines keep the carriage return", () => {
    expect(extractSelectedCode("", `a\r
b\r
`, undefined, range(1, 2, "additions")));
  });
});

describe("extractSelectedCode with file diff", () => {
  const full = { isPartial: false, hunks: [], additionLines: [`a1
`, `a2
`, "a3"], deletionLines: [`d1\r
`, `d2
`] };
  const partial = {
    isPartial: true,
    hunks: [
      { additionStart: 10, additionCount: 2, additionLineIndex: 0, deletionStart: 10, deletionCount: 1, deletionLineIndex: 0 },
      { additionStart: 30, additionCount: 1, additionLineIndex: 2, deletionStart: 29, deletionCount: 0, deletionLineIndex: 1 }
    ],
    additionLines: [`x10
`, `x11
`, `x30
`],
    deletionLines: [`y10
`]
  };
  test("full diff additions", () => {
    expect(extractSelectedCode("", "", full, range(1, 3, "additions")));
  });
  test("full diff deletions strips line endings", () => {
    expect(extractSelectedCode("", "", full, range(1, 2, "deletions")));
  });
  test("full diff past the end", () => {
    expect(extractSelectedCode("", "", full, range(2, 9, "additions")));
  });
  test("partial diff across hunks", () => {
    expect(extractSelectedCode("", "", partial, range(9, 31, "additions")));
  });
  test("partial diff deletions", () => {
    expect(extractSelectedCode("", "", partial, range(10, 30, "deletions")));
  });
  test("partial diff outside hunks", () => {
    expect(extractSelectedCode("", "", partial, range(15, 20, "additions")));
  });
});

describe("isSameSelection", () => {
  test("both null", () => {
    expect(isSameSelection(null, null));
  });
  test("one null", () => {
    expect([isSameSelection(range(1, 2), null), isSameSelection(null, range(1, 2))]);
  });
  test("same object", () => {
    const value = range(1, 2, "additions");
    expect(isSameSelection(value, value));
  });
  test("equal values", () => {
    expect(isSameSelection(range(1, 2, "additions"), range(1, 2, "additions")));
  });
  test("different start, end or side", () => {
    expect([
      isSameSelection(range(1, 2, "additions"), range(0, 2, "additions")),
      isSameSelection(range(1, 2, "additions"), range(1, 3, "additions")),
      isSameSelection(range(1, 2, "additions"), range(1, 2, "deletions")),
      isSameSelection(range(1, 2), range(1, 2, "additions"))
    ]);
  });
});
