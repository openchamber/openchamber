import { describe, expect, test } from "nsh/test";

import { calendarPreferences } from "../../src/ui/calendar-preferences";
import { choosePopupSide } from "../../src/ui/popup-side";
import { updateProgressPercent } from "../../src/ui/update-progress";

describe("choosePopupSide", () => {
  test("opens upward from a trigger near the bottom of the window, as in Mini Chat", () => {
    expect(choosePopupSide("bottom", { top: 610, bottom: 638 }, { top: 0, bottom: 760 })).toBe("top");
  });
  test("keeps the preferred side when it has room", () => {
    expect(choosePopupSide("bottom", { top: 277, bottom: 305 }, { top: 0, bottom: 740 })).toBe("bottom");
  });
  test("opens downward from a trigger near the top when upward is preferred", () => {
    expect(choosePopupSide("top", { top: 120, bottom: 148 }, { top: 40, bottom: 700 })).toBe("bottom");
  });
  test("keeps the preferred side when the other side is smaller still", () => {
    expect(choosePopupSide("bottom", { top: 100, bottom: 128 }, { top: 0, bottom: 300 })).toBe("bottom");
  });
});

describe("updateProgressPercent", () => {
  test("rounds a plain downloading ratio", () => {
    expect(updateProgressPercent({ downloaded: 660, total: 980 })).toBe(67);
  });
  test("stays at 0 when main has not sent a total yet", () => {
    expect(updateProgressPercent(null)).toBe(0);
    expect(updateProgressPercent({ downloaded: 42, total: undefined })).toBe(0);
  });
  test("clamps a differential download that reports more bytes than its total", () => {
    expect(updateProgressPercent({ downloaded: 15_368, total: 980 })).toBe(100);
  });
  test("stays at 100 at completion", () => {
    expect(updateProgressPercent({ downloaded: 980, total: 980 })).toBe(100);
  });
});

describe("calendarPreferences", () => {
  test("an explicit week start and clock beat the locale's", () => {
    const prefs = calendarPreferences("en-US", "24h", "monday");
    expect(prefs.use24Hour).toBe(true);
    expect(prefs.weekStartsOn).toBe(1);
    expect(prefs.weekdays.map((day) => day.value)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
  test("a Sunday start keeps the week from Sunday", () => {
    expect(calendarPreferences("en-US", "12h", "sunday").weekdays.map((day) => day.value)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});
