import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { linkedItemOpenControlStates } from "../../src/ui/linked-item-open-control.states";
import reactDark from "../../units/linked-item-open-control/react.dark.layout.json";
import reactLight from "../../units/linked-item-open-control/react.light.layout.json";
import interactions from "../../units/linked-item-open-control/interactions.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "linked-item-open-control";

describe("LinkedItemOpenControl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const ids = linkedItemOpenControlStates.flatMap(({ id }) => [id, `${id}-frame`]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null; bounds: { height: number }; background: string | null; effectiveOpacity: number }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout node: ${id}`);
        const style = app.viewStyle(`id:${id}`);
        expectReactBox({
          id, height: app.layout(`id:${id}`)?.height, fill: style?.backgroundColor ?? null, opacity: style?.effectiveOpacity,
        }, {
          id, height: expected.bounds.height, fill: expected.background, opacity: expected.effectiveOpacity,
        });
      }
    });

    test(`text matches React (${scheme})`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      expect(app.texts()).toEqual(
        react.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []),
      );
    });
  }

  test("only the control handles the press and hands off the original URL once", async () => {
    const app = await openUnit(UNIT);
    for (const { id, url, isExternalHttpUrl } of linkedItemOpenControlStates) {
      const target = `id:${id}`;
      expect(app.accessibility(target)).toMatchObject({
        role: isExternalHttpUrl ? "link" : "button",
        name: "",
        disabled: false,
      });
      await app.press(target);
      expect(probeCount(app, `web:${id}:${url}`)).toBe(isExternalHttpUrl ? 1 : 0);
      expect(probeCount(app, `app:${id}:${url}`)).toBe(isExternalHttpUrl ? 0 : 1);
      expect(probeCount(app, `row:${id}`)).toBe(0);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(UNIT);
      const state = linkedItemOpenControlStates.find((candidate) => candidate.id === from);
      if (!state) throw new Error(`Missing fixture state: ${from}`);
      const target = `id:${from}`;
      const restFill = app.viewStyle(target)?.backgroundColor ?? null;
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
      }
      const kind = state.isExternalHttpUrl ? "web" : "app";
      const opens = steps.some((step) => "press" in step
        || ("key" in step && (step.key === "Enter" || (step.key === "Space" && kind === "app"))));
      expect(probeCount(app, `${kind}:${from}:${state.url}`)).toBe(opens ? 1 : 0);
      expect(probeCount(app, `row:${from}`)).toBe(0);
      const fill = app.viewStyle(target)?.backgroundColor ?? null;
      if (steps.some((step) => "key" in step && step.key === "Tab")) expect(fill).not.toBe(restFill);
      else expect(fill).toBe(restFill);
    });
  }
});
