import { describe, expect, test } from "bun:test";

import type { Value } from "../../src/web/page/dom";
import { createRows, viewable } from "../../src/web/page/list-rows";

const items = (ids: string, version = "") => [...ids].map((id) => id + version);
const byId = (item: Value) => String(item)[0];

function filled(ids: string) {
  const rows = createRows<string>();
  const each = items(ids);
  rows.guess(10);
  rows.follow(undefined, each, undefined);
  [...ids].forEach((id, index) => {
    rows.hold(index, id);
    rows.measured(index, 20 + index);
  });
  return { rows, each };
}

const cells = (rows: ReturnType<typeof createRows<string>>) => Array.from({ length: rows.count }, (_, index) => rows.cell(index) ?? "-").join("");

describe("rows of a page list", () => {
  test("a keyed change keeps the cell and the height of every row that stays", () => {
    const { rows, each } = filled("abcdef");
    rows.follow(each, items("xafcbe", "2"), byId);
    expect(cells(rows)).toBe("-afcbe");
    expect([0, 1, 2, 3, 4, 5].map(rows.sizeOf)).toEqual([10, 20, 25, 22, 21, 24]);
  });

  test("without keys a row is known by its item", () => {
    const { rows, each } = filled("abc");
    rows.follow(each, [each[2]!, each[0]!, "b2"], undefined);
    expect(cells(rows)).toBe("ca-");
  });

  test("a source that tells its splice is not read", () => {
    const { rows, each } = filled("abc");
    const next = { length: 5, at: () => { throw new Error("read"); }, spliceFrom: () => [0, 0, 2] as const };
    rows.follow(each, next, byId);
    expect(cells(rows)).toBe("--abc");
    expect(rows.top(3)).toBe(40);
  });

  test("a splice that takes a row out and puts it back keeps its cell", () => {
    const { rows, each } = filled("abcd");
    const next = { length: 5, at: (index: number) => "a2,x2,c2,b2,d2".split(",")[index], spliceFrom: () => [1, 2, 3] as const };
    rows.follow(each, next, byId);
    expect(cells(rows)).toBe("a-cbd");
  });

  test("tops follow a height measured in the middle", () => {
    const { rows } = filled("abcd");
    expect(rows.total()).toBe(86);
    expect(rows.measured(1, 100)).toBe(true);
    expect(rows.measured(1, 100)).toBe(false);
    expect(rows.total()).toBe(165);
    expect(rows.at(19)).toBe(0);
    expect(rows.at(119)).toBe(1);
    expect(rows.at(120)).toBe(2);
    expect(rows.at(9999)).toBe(3);
  });

  test("a row counts as shown from its share on screen, and whole rows always do", () => {
    const { rows } = filled("abcd");
    expect(viewable(rows, 10, 40, {})).toEqual([0, 2]);
    expect(viewable(rows, 11, 40, { visible: 0.5 })).toEqual([1, 1]);
    expect(viewable(rows, 0, 0, {})).toEqual([-1, -1]);
    expect(viewable(rows, 500, 40, {})).toEqual([-1, -1]);
  });
});
