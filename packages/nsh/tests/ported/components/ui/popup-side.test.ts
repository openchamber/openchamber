import { describe, expect, test } from "nsh/test";

import { choosePopupSide } from "../../../../src/ported/components/ui/popup-side";

describe("choosePopupSide", () => {
  test("opens upward from a trigger near the bottom of Mini Chat", () => {
    expect(choosePopupSide("bottom", { top: 610, bottom: 638 }, { top: 0, bottom: 760 })).toBe("top");
  });

  test("keeps the preferred side when it has room", () => {
    expect(choosePopupSide("bottom", { top: 277, bottom: 305 }, { top: 0, bottom: 740 })).toBe("bottom");
  });

  test("opens downward from a trigger near the top", () => {
    expect(choosePopupSide("top", { top: 120, bottom: 148 }, { top: 40, bottom: 700 })).toBe("bottom");
  });

  test("keeps the preferred side if the other side has even less room", () => {
    expect(choosePopupSide("bottom", { top: 100, bottom: 128 }, { top: 0, bottom: 300 })).toBe("bottom");
  });
});
