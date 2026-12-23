import { describe, expect, test } from "nsh/test";

import { machineTargetItemsStates } from "../../src/ui/machine-target-items.states";
import interactions from "../../units/machine-target-items/interactions.json";
import reactDark from "../../units/machine-target-items/react.dark.layout.json";
import reactLight from "../../units/machine-target-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const base = "machine-target-items-base";

async function openActions(scheme: "light" | "dark" = "light") {
  const app = await openUnit("machine-target-items", { colorScheme: scheme });
  await app.waitFor(`id:${base}-quick`);
  return app;
}

describe("WorktreeCreateActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openActions(scheme);
      expectHeightsAndFills(app, react);
      for (const { id, custom } of machineTargetItemsStates) {
        expect(app.count(`id:${id}-quick`)).toBe(1);
        expect(app.count(`id:${id}-custom`)).toBe(custom ? 1 : 0);
      }
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} (${scheme})`, async () => {
        const app = await openActions(scheme);
        for (const step of steps) {
          if ("press" in step) await app.press(`id:${step.press}`);
          else if ("hover" in step) await app.hover(`id:${step.hover}`);
          else await app.keyboard.press(step.key.toLowerCase());
        }
        const ranActions = id.endsWith("-press") || id.endsWith("-keyboard");
        expect(probeCount(app, `${from}:onQuick`)).toBe(ranActions ? 1 : 0);
        expect(probeCount(app, `${from}:onCustom`)).toBe(ranActions ? 1 : 0);
        for (const { id: stateID } of machineTargetItemsStates) {
          expect(probeCount(app, `${stateID}:parent`)).toBe(0);
          if (stateID === from) continue;
          expect(probeCount(app, `${stateID}:onQuick`)).toBe(0);
          expect(probeCount(app, `${stateID}:onCustom`)).toBe(0);
        }
        const hovered = steps.find((step) => "hover" in step)?.hover;
        const focused = id.endsWith("-keyboard") ? `${from}-custom` : undefined;
        const highlighted = hovered ?? focused;
        if (highlighted) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === highlighted);
          const fill = expected?.states?.hover?.background;
          expect(fill).toBeTruthy();
          expectReactBox({ id: highlighted, hover: app.viewStyle(`id:${highlighted}`)?.backgroundColor ?? null }, { id: highlighted, hover: fill });
        }
      });
    }
  }

  test("shows React's texts", async () => {
    const app = await openActions();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names both actions and includes the target machine in their accessible names", async () => {
    const app = await openActions();
    for (const { id, direction, custom, props: { machine } } of machineTargetItemsStates) {
      const target = direction === "rtl" ? `\u2068${machine}\u2069` : machine;
      expect(app.accessibility(`id:${id}-quick`)).toMatchObject({
        role: "button",
        name: target ? `Schneller Worktree auf ${target}` : "Schneller Worktree",
      });
      if (custom) {
        expect(app.accessibility(`id:${id}-custom`)).toMatchObject({
          role: "button",
          name: target ? `Neuer Worktree auf ${target}…` : "Neuer Worktree…",
        });
      }
    }
  });

  test("offers only quick creation when no custom action was supplied", async () => {
    const app = await openActions();
    const id = "machine-target-items-quick-only";
    await expect(app.press(`id:${id}-custom`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    await app.press(`id:${id}-quick`);
    expect(probeCount(app, `${id}:onQuick`)).toBe(1);
    expect(probeCount(app, `${id}:onCustom`)).toBe(0);
    expect(probeCount(app, `${id}:parent`)).toBe(0);
  });
});
