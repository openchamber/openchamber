import { expectReactBox } from "../helpers/react-box";
import { Path2D } from "nsh";
import { describe, expect, test } from "nsh/test";

import { holidayOrnamentPaths } from "../../src/ui/holiday-ornaments-drawing";
import { holidayOrnamentsStates } from "../../src/ui/holiday-ornaments.states";
import reactDark from "../../units/holiday-ornaments/react.dark.layout.json";
import reactLight from "../../units/holiday-ornaments/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ornaments = holidayOrnamentsStates.flatMap((frame) => [...frame.ornaments]);

describe("HolidayOrnamentIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("holiday-ornaments", { colorScheme: scheme });
      for (const { id } of [...holidayOrnamentsStates, ...ornaments]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React box: ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("the ornament gallery has no text or accessible images", async () => {
    const app = await openUnit("holiday-ornaments");
    expect(app.texts()).toEqual(reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []));
    for (const { id } of ornaments) expect(app.accessibility(`id:${id}`)).toBe(null);
  });

  test("every drawing has paths NSH can paint", () => {
    for (const { ornament, variant } of ornaments) {
      const paths = holidayOrnamentPaths(ornament, variant);
      expect(paths.length).toBeGreaterThan(0);
      for (const { d } of paths) expect(() => new Path2D(d)).not.toThrow();
    }
  });

  test("the colors cycle, and only the white US star has an outline", () => {
    expect([0, 1, 2, 3, 4].map((variant) => holidayOrnamentPaths("heart", variant)[0].fill))
      .toEqual(["#f43f5e", "#fb7185", "#e11d48", "#f9a8d4", "#f43f5e"]);
    expect([0, 1, 2].map((variant) => holidayOrnamentPaths("usStar", variant)[0].stroke))
      .toEqual([undefined, "#1d4ed8", undefined]);
    expect(holidayOrnamentPaths("clover", 2)[1].stroke).toBe("var(--surface-background)");
  });

  test("an absent palette color keeps SVG's default fill and removes a variable stroke", () => {
    expect(holidayOrnamentPaths("heart", -1)[0].fill).toBe(undefined);
    expect(holidayOrnamentPaths("snowflake", 0.5).map(({ fill, stroke }) => ({ fill, stroke })))
      .toEqual(Array.from({ length: 6 }, () => ({ fill: "none", stroke: undefined })));
    expect(holidayOrnamentPaths("clover", -4)).toEqual(holidayOrnamentPaths("clover", 0));
    expect(holidayOrnamentPaths("lantern", -1)).toEqual(holidayOrnamentPaths("lantern", 0));
  });
});
