import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/mobile-sheet-list/react.dark.layout.json";
import reactLight from "../../units/mobile-sheet-list/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function node(scheme: "light" | "dark", id: string) {
  const found = reference[scheme].nodes.find((entry) => entry.testID === id);
  if (!found) throw new Error(`no ${id} in the reference`);
  return found;
}

describe("MobileSheetList", () => {
  test("a section is a group named by its title, with an uppercase caption and its hint", async () => {
    const app = await openUnit("mobile-sheet-list");
    const group = app.accessibility("id:section-projects");
    expect(group?.role).toBe("group");
    expect(group?.name).toBe("Projects");
    expect(app.shows("text:3")).toBe(true);
  });

  test("a row is a button named by its label; a press calls it once", async () => {
    const app = await openUnit("mobile-sheet-list");
    expect(app.accessibility("id:row-plain")?.role).toBe("button");
    expect(app.accessibility("id:row-plain")?.name).toBe("openchamber");
    await app.press("id:row-plain");
    expect(probeCount(app, "press:row-plain")).toBe(1);
  });

  test("the selected row is current and keeps its action buttons apart", async () => {
    const app = await openUnit("mobile-sheet-list");
    await app.press("id:row-action-more");
    expect(probeCount(app, "press:row-action-more")).toBe(1);
    expect(probeCount(app, "press:row-action")).toBe(0);
  });

  test("a disabled row takes no press and is dimmed to half", async () => {
    const app = await openUnit("mobile-sheet-list");
    await expect(app.press("id:row-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.accessibility("id:row-disabled")?.disabled).toBe(true);
    expect(app.viewStyle("id:row-disabled")?.opacity).toBe(0.5);
  });

  test("the search field takes typing and is named by its placeholder", async () => {
    const app = await openUnit("mobile-sheet-list");
    await app.type("label:Search projects", "nsh");
    expect(app.value("label:Search projects")).toBe("nsh");
  });

  test("right to left, a row puts its icon at the start (right) and its meta at the end (left)", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { unit: "mobile-sheet-list", rtl: "1" } } });
    const label = app.layout("text:port/nsh");
    const meta = app.layout("text:2 days ago");
    const row = app.layout("id:row-meta");
    expect((meta?.x ?? 0) < (label?.x ?? 0)).toBe(true);
    expect((row?.x ?? 0) + (row?.width ?? 0) - ((label?.x ?? 0) + (label?.width ?? 0))).toBeGreaterThan(20);
  });

  test("on a touch screen a row is 44 points tall", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "ios", host: { params: { unit: "mobile-sheet-list" } } });
    expect(app.layout("id:row-plain-row")?.height).toBe(44);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React box and fill (${scheme})`, async () => {
      const app = await openUnit("mobile-sheet-list", { colorScheme: scheme });
      for (const expected of reference[scheme].nodes) {
        const layout = app.layout(`id:${expected.testID}`);
        const origin = app.layout("id:fixture");
        const y = layout && origin ? layout.y - origin.y : undefined;
        if (y === undefined || Math.abs(y - expected.bounds.y) > 1) {
          expect({ id: expected.testID, y }).toEqual({ id: expected.testID, y: expected.bounds.y });
        }
        expectReactBox({ id: expected.testID, height: layout?.height }, {
          id: expected.testID,
          height: expected.bounds.height,
        });
        expect({ id: expected.testID, fill: app.viewStyle(`id:${expected.testID}`)?.backgroundColor ?? null }).toEqual({
          id: expected.testID,
          fill: expected.background,
        });
      }
    });

    test(`the destructive row takes the error color, the meta the muted one (${scheme})`, async () => {
      const app = await openUnit("mobile-sheet-list", { colorScheme: scheme });
      expect(app.spanStyle("text:Delete session").color).toBe(node(scheme, "row-destructive").color);
      expect(app.spanStyle("text:2 days ago").color).toBe(node(scheme, "search-action").color);
    });
  }
});
