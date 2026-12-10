import { describe, expect, test } from "bun:test";
import { cellKey, movedCell, rangeBounds } from "@/components/views/files/previews/workbook/model";

describe("movedCell", () => {
  test("row insert before", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 2, delta: 1 }, 5, 3));
  });
  test("row insert at the row", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 5, delta: 1 }, 5, 3));
  });
  test("row insert after", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 6, delta: 1 }, 5, 3));
  });
  test("row delete before", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 2, delta: -1 }, 5, 3));
  });
  test("row delete the row", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 5, delta: -1 }, 5, 3));
  });
  test("row delete after", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 6, delta: -1 }, 5, 3));
  });
  test("column insert and delete", () => {
    expect([
      movedCell({ sheet: 0, axis: "column", at: 1, delta: 1 }, 4, 1),
      movedCell({ sheet: 0, axis: "column", at: 1, delta: -1 }, 4, 1),
      movedCell({ sheet: 0, axis: "column", at: 0, delta: -1 }, 4, 2),
      movedCell({ sheet: 0, axis: "column", at: 3, delta: 1 }, 4, 2)
    ]);
  });
  test("zero coordinates", () => {
    expect(movedCell({ sheet: 0, axis: "row", at: 0, delta: 1 }, 0, 0));
  });
});

describe("cellKey", () => {
  test("values", () => {
    expect([cellKey(0, 0), cellKey(12, 3), cellKey(-1, 1.5)]);
  });
});

describe("rangeBounds", () => {
  test("single cell", () => {
    expect(rangeBounds("A1"));
  });
  test("range", () => {
    expect(rangeBounds("B2:D10"));
  });
  test("absolute markers", () => {
    expect(rangeBounds("$A$1:$C$3"));
  });
  test("lowercase", () => {
    expect(rangeBounds("aa10:ab20"));
  });
  test("multi-letter columns", () => {
    expect([rangeBounds("Z1"), rangeBounds("AA1"), rangeBounds("XFD1048576")]);
  });
  test("invalid", () => {
    expect(["", "A", "1", "A1:", "A1:B", "Sheet1!A1", "A:C", "1:3", "A1 "].map(rangeBounds));
  });
  test("row zero", () => {
    expect(rangeBounds("A0"));
  });
});
