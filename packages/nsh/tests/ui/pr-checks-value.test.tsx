import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { prChecksValueStates } from "../../src/ui/pr-checks-value.states";
import reactDark from "../../units/pr-checks-value/react.dark.layout.json";
import reactLight from "../../units/pr-checks-value/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...prChecksValueStates];

describe("PrChecksValue", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dot takes React's colour for the worst state and the row React's size, ${scheme}`, async () => {
      const app = await openUnit("pr-checks-value", { colorScheme: scheme, clock: {} });
      let compared = 0;
      for (const { id } of states) {
        const row = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const dot = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-dot`);
        if (!row || !dot) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, dot: app.viewStyle(`id:${id}-dot`)?.backgroundColor ?? null }, {
          id, height: row.bounds.height, dot: dot.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("the value reads passed out of all, as React's test checks", async () => {
    const app = await openUnit("pr-checks-value");
    const texts = app.texts();
    for (const { props } of states) expect(texts).toContain(`${props.checks.success}/${props.checks.total}`);
  });

  test("a failure turns the dot red over a running check, running yellow, all passed green", async () => {
    const app = await openUnit("pr-checks-value", { clock: {} });
    const failed = app.viewStyle("id:pr-checks-value-failed-dot")?.backgroundColor;
    const running = app.viewStyle("id:pr-checks-value-running-dot")?.backgroundColor;
    const passed = app.viewStyle("id:pr-checks-value-passed-dot")?.backgroundColor;
    expect(new Set([failed, running, passed]).size).toBe(3);
    expect(app.viewStyle("id:pr-checks-value-none-passed-dot")?.backgroundColor).toBe(failed);
  });

  test("the dot blinks once a second only while a check runs, and is hidden from assistive technologies", async () => {
    const app = await openUnit("pr-checks-value", { clock: {} });
    const opacity = (id: string) => app.viewStyle(`id:${id}-dot`)?.opacity;
    expect(opacity("pr-checks-value-running")).toBe(1);
    await app.wait(1000);
    expect(opacity("pr-checks-value-running")).toBe(Math.fround(0.4));
    expect(opacity("pr-checks-value-passed")).toBe(1);
    expect(opacity("pr-checks-value-none-passed")).toBe(1);
    await app.wait(1000);
    expect(opacity("pr-checks-value-running")).toBe(1);
    expect(app.accessibility("id:pr-checks-value-running-dot")).toBe(null);
  });
});
