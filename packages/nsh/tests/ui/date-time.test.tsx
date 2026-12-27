import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { calendarPreferences } from "../../src/ui/calendar-preferences";
import { openUnit } from "../helpers/open-unit";
import closedDark from "../../units/date-time/react.dark.layout.json";
import closedLight from "../../units/date-time/react.light.layout.json";
import openDark from "../../units/date-time-open/react.dark.layout.json";
import openLight from "../../units/date-time-open/react.light.layout.json";

const reference = {
  "date-time": { light: closedLight, dark: withoutTriggerSheen(closedDark) },
  "date-time-open": { light: openLight, dark: withoutTriggerSheen(openDark) },
};

const TODAY = new Date(2026, 2, 18, 12);

function open(unit: string, options: Omit<OpenOptions, "host"> = {}): Promise<App> {
  return openUnit(unit, { clock: { time: TODAY }, ...options });
}

function calls(app: App, prefix: string): string[] {
  const recorded = app.storage()[PROBE_KEY] ?? "";
  return recorded
    .split("\n")
    .filter((call) => call.startsWith(prefix))
    .map((call) => call.slice(prefix.length));
}

describe("DatePicker", () => {
  test("the trigger is named by its label and shows the date or the placeholder", async () => {
    const app = await open("date-time");
    expect(app.accessibility("id:date-value")).toMatchObject({ role: "button", name: "Date", expanded: false });
    expect(app.texts()).toContain("Mar 24, 2026");
    expect(app.texts()).toContain("Select date");
  });

  test("pressing the trigger opens the month of the value, weeks from Sunday", async () => {
    const app = await open("date-time");
    await app.press("id:date-value");
    await app.waitFor("id:date-value-popup");
    expect(app.accessibility("id:date-value")?.expanded).toBe(true);
    for (const text of ["March 2026", "Sun", "Mon", "Sat", "Tue", "Jump to today"]) expect(app.texts()).toContain(text);
    const center = (id: string) => {
      const box = app.layout(`id:${id}`);
      return box ? box.x + box.width / 2 : NaN;
    };
    expect(Math.abs(center("date-value-day-2026-03-01") - center("date-value-weekday-0"))).toBeLessThan(4);
    expect(Math.abs(center("date-value-day-2026-03-07") - center("date-value-weekday-6"))).toBeLessThan(4);
    expect(app.count("role:button[Previous month]")).toBe(1);
    expect(app.enabled("label:Previous month")).toBe(true);
  });

  test("the month buttons move the month and a new opening goes back to the value's", async () => {
    const app = await open("date-time");
    await app.press("id:date-value");
    await app.press("label:Next month");
    await app.press("label:Next month");
    expect(app.texts()).toContain("May 2026");
    await app.press("label:Previous month");
    expect(app.texts()).toContain("April 2026");
    await app.keyboard.press("escape");
    await app.waitFor("id:date-value-popup", { state: "gone" });
    await app.press("id:date-value");
    expect(app.texts()).toContain("March 2026");
  });

  test("picking a day reports it and closes the calendar", async () => {
    const app = await open("date-time");
    await app.press("id:date-value");
    await app.press("id:date-value-day-2026-03-27");
    expect(calls(app, "date:date-value:")).toEqual(["2026-03-27"]);
    await app.waitFor("id:date-value-popup", { state: "gone" });
    expect(app.texts()).toContain("Mar 27, 2026");
    expect(app.accessibility("id:date-value")?.expanded).toBe(false);
  });

  test("the footer names the weekday, or Today; Jump to today picks today and stays open", async () => {
    const app = await open("date-time");
    await app.press("id:date-value");
    expect(app.texts()).toContain("Tue");
    await app.press("label:Next month");
    await app.press("Jump to today");
    expect(calls(app, "date:date-value:")).toEqual(["2026-03-18"]);
    expect(app.shows("id:date-value-popup")).toBe(true);
    expect(app.texts()).toContain("March 2026");
    expect(app.texts()).toContain("Today");
  });

  test("with disablePast the first month and the past days take no press", async () => {
    const app = await open("date-time-open");
    expect(app.enabled("label:Previous month")).toBe(false);
    expect(app.accessibility("id:date-open-day-2026-03-17")?.disabled).toBe(true);
    expect(app.accessibility("id:date-open-day-2026-03-18")?.disabled).toBe(false);
    await expect(app.press("id:date-open-day-2026-03-10")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(app, "date:date-open:")).toEqual([]);
    await app.press("label:Next month");
    expect(app.enabled("label:Previous month")).toBe(true);
  });

  test("the selected day is selected for screen readers", async () => {
    const app = await open("date-time-open");
    expect(app.accessibility("id:date-open-day-2026-03-24")?.selected).toBe(true);
    expect(app.accessibility("id:date-open-day-2026-03-25")?.selected).toBe(false);
  });

  test("a disabled picker does not open", async () => {
    const app = await open("date-time");
    expect(app.accessibility("id:date-disabled")?.disabled).toBe(true);
    expect(app.viewStyle("id:date-disabled")?.opacity).toBe(0.5);
    await expect(app.press("id:date-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.shows("id:date-disabled-popup")).toBe(false);
  });

  test("without a today of its own it takes the clock's day, and becoming disabled closes it", async () => {
    const app = await open("date-time-clock");
    await app.press("id:date-clock");
    expect(app.texts()).toContain("March 2026");
    await app.press("Jump to today");
    expect(calls(app, "date:date-clock:")).toEqual(["2026-03-18"]);
    expect(app.texts()).toContain("Today");
    await app.keyboard.press("mod+shift+d");
    await app.waitFor("id:date-clock-popup", { state: "gone" });
    expect(app.accessibility("id:date-clock")?.disabled).toBe(true);
  });

  test("without a week start of its own the calendar begins like the Weekly day names", async () => {
    const app = await open("date-time-clock");
    await app.press("id:date-clock");
    const first = calendarPreferences("en-US").weekStartsOn;
    const left = (day: number) => app.layout(`id:date-clock-weekday-${day}`)?.x ?? NaN;
    for (const day of [0, 1, 2, 3, 4, 5, 6].filter((value) => value !== first)) expect(left(first)).toBeLessThan(left(day));
    expect(first).toBe(1);
  });
});

describe("TimePill", () => {
  test("shows the hour, minutes and period of a 24-hour value", async () => {
    const app = await open("date-time");
    expect(app.value("id:time-12h-hour")).toBe("02");
    expect(app.value("id:time-12h-minute")).toBe("05");
    expect(app.texts()).toContain("PM");
    expect(app.value("id:time-24h-hour")).toBe("09");
    expect(app.value("id:time-24h-minute")).toBe("30");
    expect(app.accessibility("id:time-12h-hour")?.name).toBe("Hours");
    expect(app.accessibility("id:time-12h-minute")?.name).toBe("Minutes");
  });

  test("focus clears the field; two digits commit the hour and move to the minutes", async () => {
    const app = await open("date-time");
    await app.type("id:time-12h-hour", "");
    expect(app.value("id:time-12h-hour")).toBe("");
    await app.type("id:time-12h-hour", "11");
    expect(calls(app, "time:time-12h:")).toEqual(["23:05"]);
    expect(app.value("id:time-12h-hour")).toBe("11");
    expect(app.value("id:time-12h-minute")).toBe("");
    await app.type("id:time-12h-minute", "45");
    expect(calls(app, "time:time-12h:")).toEqual(["23:05", "23:45"]);
  });

  test("a single digit commits padded when the field is left", async () => {
    const app = await open("date-time");
    await app.type("id:time-24h-hour", "");
    await app.type("id:time-24h-hour", "7");
    await app.keyboard.press("tab");
    expect(calls(app, "time:time-24h:")).toEqual(["07:30"]);
  });

  test("Up and Down step the focused field and wrap", async () => {
    const app = await open("date-time");
    await app.type("id:time-24h-minute", "");
    await app.keyboard.press("down");
    expect(calls(app, "time:time-24h:")).toEqual(["09:29"]);
    await app.type("id:time-12h-hour", "");
    await app.keyboard.press("up");
    expect(calls(app, "time:time-12h:")).toEqual(["15:05"]);
    await app.type("id:time-24h-hour", "");
    await app.type("id:time-24h-hour", "23");
    await app.type("id:time-24h-hour", "");
    await app.keyboard.press("up");
    expect(calls(app, "time:time-24h:").at(-1)).toBe("00:29");
  });

  test("Right moves from the hour to the minutes and Left at the start moves back", async () => {
    const app = await open("date-time");
    await app.type("id:time-24h-hour", "");
    await app.keyboard.press("right");
    expect(app.value("id:time-24h-hour")).toBe("09");
    expect(app.value("id:time-24h-minute")).toBe("");
    await app.keyboard.press("left");
    expect(app.value("id:time-24h-minute")).toBe("30");
    expect(app.value("id:time-24h-hour")).toBe("");
  });

  test("Left inside a typed minute stays in the minutes", async () => {
    const app = await open("date-time");
    await app.type("id:time-24h-minute", "");
    await app.type("id:time-24h-minute", "3");
    await app.keyboard.press("left");
    expect(app.value("id:time-24h-hour")).toBe("09");
    expect(app.value("id:time-24h-minute")).toBe("3");
  });

  test("the period select switches AM and PM", async () => {
    const app = await open("date-time");
    expect(app.accessibility("label:Period")).toMatchObject({ role: "combobox" });
    await app.press("label:Period");
    await app.press("AM");
    expect(calls(app, "time:time-12h:")).toEqual(["02:05"]);
    expect(app.texts()).toContain("AM");
  });
});

for (const unit of ["date-time", "date-time-open"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${unit}, ${scheme})`, async () => {
      const app = await open(unit, { colorScheme: scheme });
      for (const node of reference[unit][scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
        const style = app.viewStyle(`id:${node.testID}`);
        expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
      }
    });
  }
}

for (const scheme of ["light", "dark"] as const) {
  test(`hover takes the React hover fills (${scheme})`, async () => {
    const closed = reference["date-time"][scheme].nodes;
    const app = await open("date-time", { colorScheme: scheme });
    await app.hover("id:date-value");
    expectReactBox({ id: "date-value", hover: app.viewStyle("id:date-value")?.backgroundColor ?? null }, {
      id: "date-value", hover: closed.find((node) => node.testID === "date-value")?.states.hover.background,
    });
    await app.hover("id:time-12h-period");
    expectReactBox({ id: "time-12h-period", hover: app.viewStyle("id:time-12h-period")?.backgroundColor ?? null }, {
      id: "time-12h-period", hover: closed.find((node) => node.testID === "time-12h-period")?.states.hover.background,
    });

    const opened = reference["date-time-open"][scheme].nodes;
    const popup = await open("date-time-open", { colorScheme: scheme });
    for (const id of ["date-open-day-2026-03-25", "date-open-day-2026-04-02", "date-open-next"]) {
      await popup.hover(`id:${id}`);
      expectReactBox({ id, fill: popup.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
        id,
        fill: opened.find((node) => node.testID === id)?.states.hover.background ?? null,
      });
    }
  });
}
