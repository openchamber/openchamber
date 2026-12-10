import { describe, expect, test } from "bun:test";
import { isReadFromLegacyValue, isSameSettingValue } from "@/lib/settings/settingValue";
const same = (left, right) => isSameSettingValue(left, right);

describe("isReadFromLegacyValue", () => {
  test("keys", () => {
    expect(["keepEarlierReplies", "themeId", "", "KeepEarlierReplies"].map((key) => isReadFromLegacyValue(key)));
  });
});

describe("isSameSettingValue", () => {
  test("identical primitives", () => {
    expect([same(1, 1), same("a", "a"), same(true, true), same(null, null), same(undefined, undefined)]);
  });
  test("different primitives", () => {
    expect([same(1, 2), same("a", "b"), same(true, false), same(0, "0"), same(null, 0)]);
  });
  test("undefined on one side", () => {
    expect([same(undefined, 1), same("x", undefined), same(undefined, null)]);
  });
  test("structural objects and arrays", () => {
    expect([
      same({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }),
      same({ a: 1, b: 2 }, { b: 2, a: 1 }),
      same([1, 2], [2, 1]),
      same([], []),
      same({}, {}),
      same({ a: undefined }, {})
    ]);
  });
  test("NaN", () => {
    expect([same(Number.NaN, Number.NaN), same(Number.NaN, null)]);
  });
});
