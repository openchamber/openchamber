import { expect, test } from "bun:test";

import { columnOf, type Diff } from "../../src/web/page/chat/diff";

const cell = (number: number) => ({ number, text: `line ${number}`, runs: [] });
const rows: Diff["rows"] = [
  { hidden: 3 },
  { old: cell(4), new: cell(4), same: true },
  { old: cell(5), new: cell(5), same: false },
  { old: null, new: cell(6), same: false },
  { old: null, new: cell(7), same: false },
];

test("lines that only the other side has are one gap as tall as all of them", () => {
  expect(columnOf(rows, "old")).toEqual([{ hidden: 3 }, { cell: cell(4), kind: "same" }, { cell: cell(5), kind: "old" }, { gap: 2 }]);
  expect(columnOf(rows, "new").map((item) => "kind" in item ? item.kind : "")).toEqual(["", "same", "new", "new", "new"]);
});

test("both sides of a split diff span the same rows", () => {
  const span = (side: "old" | "new") => columnOf(rows, side).reduce((sum, item) => sum + ("gap" in item ? item.gap : 1), 0);
  expect([span("old"), span("new")]).toEqual([rows.length, rows.length]);
});

test("one column takes the old side of a deleted line and the new one of the others", () => {
  const unified: Diff["rows"] = [{ old: cell(1), new: cell(2), same: true }, { old: cell(2), new: null, same: false }, { old: null, new: cell(3), same: false }];
  expect(columnOf(unified, "both")).toEqual([{ cell: cell(2), kind: "same" }, { cell: cell(2), kind: "old" }, { cell: cell(3), kind: "new" }]);
});
