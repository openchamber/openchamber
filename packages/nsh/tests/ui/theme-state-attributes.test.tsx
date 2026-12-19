import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { themeStateAttributesStates } from "../../src/ui/theme-state-attributes.states";
import reactDark from "../../units/theme-state-attributes/react.dark.layout.json";
import reactLight from "../../units/theme-state-attributes/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ThemeStateAttributes", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`publishes each React root state with matching fixture height and fill, ${scheme}`, async () => {
      const app = await openUnit("theme-state-attributes", { colorScheme: scheme });
      for (const { id } of themeStateAttributesStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not publish the expected state for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("renders no text", async () => {
    const app = await openUnit("theme-state-attributes");
    expect(reactLight.nodes.flatMap((node: { text?: string }) => node.text ? [node.text] : [])).toEqual([]);
    expect(app.texts()).toEqual([]);
  });

  test("refreshes at the next local daypart and when the app returns to the foreground", async () => {
    const app = await openUnit("theme-state-attributes", {
      clock: { time: new Date(2026, 0, 10, 11, 30).getTime() },
    }, { clock: "true" });
    const clock = app.clock;
    if (!clock) throw new Error("Missing test clock");
    const daypart = () => app.storage()["theme-state-daypart"];
    await app.waitUntil(() => daypart() === "morning");
    await clock.fastForward(30 * 60 * 1000 + 1000);
    expect(daypart()).toBe("day");

    await app.setLifecycle("background");
    clock.setSystemTime(new Date(2026, 0, 10, 23).getTime());
    await app.setLifecycle("active");
    expect(daypart()).toBe("night");
    await clock.fastForward(6 * 60 * 60 * 1000 + 1000);
    expect(daypart()).toBe("morning");
  });
});
