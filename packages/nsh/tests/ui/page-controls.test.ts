import { afterAll, beforeAll, expect, test } from "bun:test";

import { readDrop, safeName } from "../../src/web/page/components/drop-zone";
import { fromHex, toHex } from "../../src/web/page/components/hsb";
import { steps } from "../../src/web/page/components/steps";
import type { Value } from "../../src/web/page/dom";

test("a value lands on the step counted from the minimum, without binary dust", () => {
  const rate = steps(0.5, 2, 0.1);
  expect(rate.snap(1.2300001)).toBe(1.2);
  expect(rate.move(1.1, 1)).toBe(1.2);
  expect(rate.format(rate.move(0.7, 1))).toBe("0.8");
  expect(steps(1, 10, 4).snap(6)).toBe(5);
});

test("the last step ends at the maximum even when the steps do not reach it", () => {
  const uneven = steps(0, 10, 4);
  expect(uneven.move(8, 1)).toBe(10);
  expect(uneven.move(10, -1)).toBe(8);
  expect(uneven.move(10, 1)).toBe(10);
});

test("a value between steps moves to the next one in the direction of the key", () => {
  const tens = steps(0, 100, 10);
  expect(tens.move(14, 1)).toBe(20);
  expect(tens.move(16, -1)).toBe(10);
});

test("a page moves a tenth of the range, and never less than one step", () => {
  expect(steps(0, 100, 1).page(50, -1)).toBe(40);
  expect(steps(0, 4, 1).page(2, 1)).toBe(3);
});

test("a range without room or with unusable numbers stays at its minimum", () => {
  const none = steps(5, 1, Number.NaN);
  expect(none.fraction(9)).toBe(0);
  expect(none.clamp(Number.NaN)).toBe(5);
});

test("hex colors survive the way to hue, saturation and brightness and back", () => {
  for (const color of ["#000000", "#ffffff", "#da7c47", "#0a6cff", "#13ce66", "#7f7f7f"]) expect(toHex(fromHex(color)!)).toBe(color);
  expect(toHex(fromHex("f80")!)).toBe("#ff8800");
  expect(fromHex("#12345")).toBeUndefined();
});

test("a gray or black color keeps the hue the picker stood on", () => {
  const before = { hue: 210, saturation: 60, brightness: 40 };
  expect(fromHex("#808080", before)?.hue).toBe(210);
  expect(fromHex("#000000", before)).toEqual({ hue: 210, saturation: 60, brightness: 0 });
});

test("a dropped file's name loses its folders and what a disk refuses", () => {
  expect(safeName("a/b\\c:d?.png")).toBe("c_d_.png");
  expect(safeName("..")).toBe("attachment");
  expect(safeName("")).toBe("attachment");
});

const answers = {
  text: (value: Value) => String(value) === value || Number.isFinite(value),
  number: (value: Value) => Number.isFinite(value),
  record: (value: Value) => Object(value) === value,
};
beforeAll(() => { Object.assign(globalThis, { __nsh_page: { is: answers } }); });
afterAll(() => { delete globalThis.__nsh_page; });

const given = (name: string, text: string, type = "") => ({ file: new File([text], name, { type }), name, type, size: text.length, status: "read" });

test("a drop gives its files in order and names what it could not take", async () => {
  const files = [given("a.json", "{}"), given("big.bin", "12345"), { file: null, name: "huge.zip", type: "", size: 9, status: "tooLarge" }, given("b.x", "ok", "text/css")];
  const { items, rejected, tooLarge, folders, id } = await readDrop({ maxBytes: 4 }, { files });
  expect(items).toEqual([
    { filename: "a.json", mime: "application/json", size: 2, bytes: new TextEncoder().encode("{}") },
    { filename: "b.x", mime: "text/css", size: 2, bytes: new TextEncoder().encode("ok") },
  ]);
  expect({ rejected, tooLarge, folders, id }).toEqual({ rejected: ["big.bin", "huge.zip"], tooLarge: ["big.bin", "huge.zip"], folders: [], id: 0 });
});

test("a zone that is off reads nothing", async () => {
  expect(await readDrop({ disabled: true }, { files: [given("a.txt", "a")] })).toEqual({ items: [], rejected: [], tooLarge: [], folders: [], id: 0 });
});
