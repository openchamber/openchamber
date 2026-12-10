import { describe, expect, test } from "bun:test";
import { mobileConnectionInputClass, mobileInputKeyboardProps } from "@/apps/mobileConnectionUi";

describe("constants", () => {
  test("keyboard props", () => {
    expect(mobileInputKeyboardProps);
  });
  test("input class", () => {
    expect(mobileConnectionInputClass);
  });
});
