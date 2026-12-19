import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { contextPanelHeaderSlotStates, headerSlotControls } from "../../src/ui/context-panel-header-slot.states";
import interactions from "../../units/context-panel-header-slot/interactions.json";
import reactDark from "../../units/context-panel-header-slot/react.dark.layout.json";
import reactLight from "../../units/context-panel-header-slot/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ContextPanelHeaderSlotProvider", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("context-panel-header-slot", { colorScheme: scheme });
      for (const { id, empty } of contextPanelHeaderSlotStates) {
        for (const part of ["frame", "header", "body", ...(empty ? [] : ["content"])]) {
          const testID = `${id}-${part}`;
          const selector = `id:${testID}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect(expected).toBeDefined();
          expectReactBox({ id: expected?.testID, y: app.layout(selector)?.y, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, y: expected?.bounds.y, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("context-panel-header-slot");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("places the toolbar in the header only when the nearest provider supplies a slot", async () => {
    const app = await openUnit("context-panel-header-slot");
    for (const { id, empty, placement, secondLabel } of contextPanelHeaderSlotStates) {
      const container = placement === "slotted" ? "header" : "body";
      if (empty) {
        expect(app.count(`id:${id}-content`)).toBe(0);
      } else {
        expect(app.count(`id:${id}-content`)).toBe(1);
        expect(app.layout(`id:${id}-content`)?.y).toBe(app.layout(`id:${id}-${container}`)?.y);
      }
      if (secondLabel) expect(app.count(`id:${id}-second`)).toBe(1);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("context-panel-header-slot");
      const oldPlace = from.endsWith("-active") ? "header" : "inline";
      const newPlace = oldPlace === "header" ? "inline" : "header";
      expect(app.count(`id:${from}-action-${oldPlace}`)).toBe(1);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      expect(probeCount(app, `${from}-toggle`)).toBe(1);
      expect(app.count(`id:${from}-action-${oldPlace}`)).toBe(0);
      expect(app.count(`id:${from}-action-${newPlace}`)).toBe(1);
      const container = newPlace === "header" ? "header" : "body";
      expect(app.layout(`id:${from}-content`)?.y).toBe(app.layout(`id:${from}-${container}`)?.y);
    });
  }

  test("slotted and inline controls keep their names, roles and press behavior", async () => {
    const app = await openUnit("context-panel-header-slot");
    for (const [state, placement] of [["active", "header"], ["inline", "inline"]]) {
      const id = `context-panel-header-slot-${state}`;
      const action = `id:${id}-action-${placement}`;
      const disabled = `id:${id}-disabled-${placement}`;
      expect(app.accessibility(`id:${id}-toggle`)).toMatchObject({ role: "button", name: headerSlotControls.toggle });
      expect(app.accessibility(action)).toMatchObject({ role: "button", name: headerSlotControls.action });
      expect(app.accessibility(disabled)).toMatchObject({ role: "button", name: headerSlotControls.disabled, disabled: true });
      await app.press(action);
      expect(probeCount(app, `${id}-action`)).toBe(1);
      await expect(app.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${id}-disabled`)).toBe(0);
    }
  });
});
