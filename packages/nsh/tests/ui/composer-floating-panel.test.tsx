import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { composerFloatingPanelStates } from "../../src/ui/composer-floating-panel.states";
import reactDark from "../../units/composer-floating-panel/react.dark.layout.json";
import reactLight from "../../units/composer-floating-panel/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...composerFloatingPanelStates];

describe("ComposerFloatingPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("composer-floating-panel", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("composer-floating-panel");
    const box = (id: string) => {
      const node = reactLight.nodes.find((candidate: { testID: string | null }) => candidate.testID === id);
      if (!node) throw new Error(`Missing React layout for ${id}`);
      return node.bounds;
    };
    const capped = "composer-floating-panel-capped";
    const surface = box(`${capped}-surface`);
    const cutOff = (id: string | null) => id?.startsWith(`${capped}-row-`) === true && box(id).y >= surface.y + surface.height;
    const below = reactLight.nodes.filter((node: { testID: string | null }) => cutOff(node.testID));
    expect(below.length).toBe(3);
    for (const node of below) expect(app.count(`id:${node.testID}`)).toBe(0);
    expectReactTexts(app, reactLight.nodes.filter((node: { testID: string | null }) => !cutOff(node.testID)));
  });

  test("the panel sits above its anchor, 12 points clear of it", async () => {
    const app = await openUnit("composer-floating-panel");
    const panel = app.layout("id:composer-floating-panel-base");
    const anchor = app.layout("id:composer-floating-panel-base-anchor");
    expect(panel && anchor ? Math.round(anchor.y - (panel.y + panel.height)) : null).toBe(12);
  });

  test("a compact header is 32 points tall", async () => {
    const app = await openUnit("composer-floating-panel");
    expect(app.layout("id:composer-floating-panel-compact-header")?.height).toBe(32);
  });

  test("a capped panel stays within its maximum height", async () => {
    const app = await openUnit("composer-floating-panel");
    expect(app.layout("id:composer-floating-panel-capped-surface")?.height).toBeLessThanOrEqual(160);
  });

  test("the panel takes its role and label", async () => {
    const app = await openUnit("composer-floating-panel");
    const node = app.accessibility("id:composer-floating-panel-capped");
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "dialog", label: "Commands" });
  });

  test("the column is at most 48rem wide", async () => {
    const app = await openUnit("composer-floating-panel");
    expect(app.layout("id:composer-floating-panel-wide-surface")?.width).toBeLessThanOrEqual(768);
  });
});
