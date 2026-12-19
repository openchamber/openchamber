import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { pluginPaneStates } from "../../src/ui/plugin-pane.states";
import reactDark from "../../units/plugin-pane/react.dark.layout.json";
import reactLight from "../../units/plugin-pane/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "plugin-pane";

describe("PluginPane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      let compared = 0;
      for (const { id } of pluginPaneStates) {
        for (const testID of [id, `${id}-retry`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          compared++;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID,
            height: expected.bounds.height,
            fill: expected.background,
          });
        }
      }
      expect(compared).toBeGreaterThanOrEqual(pluginPaneStates.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});

describe("states", () => {
  test("a guest missing from a loaded catalog failed to load; a block says so in its own words", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:plugin-pane-missing-message")?.name).toBe("This panel failed to load.");
    expect(app.count("id:plugin-pane-missing-retry")).toBe(0);
    expect(app.accessibility("id:plugin-pane-missing-block-message")?.name).not.toBe("This panel failed to load.");
  });

  test("a guest without a frame source yet is loading", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:plugin-pane-loading-message")?.name).toBe("Loading...");
    expect(app.count("id:plugin-pane-loading-retry")).toBe(0);
  });

  test("a frame that failed offers Try again, which retries once per press", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility("id:plugin-pane-error-retry")).toMatchObject({ role: "button", name: "Try again" });
    await app.press("id:plugin-pane-error-retry");
    expect(probeCount(app, "plugin-pane-error:retry")).toBe(1);
    expect(app.layout("id:plugin-pane-error-rtl-retry")!.x).toBeLessThan(app.layout("id:plugin-pane-error-rtl-message")!.x);
  });

  test("a disabled guest asks to be dismissed and shows no frame", async () => {
    const app = await openUnit(unit);
    expect(probeCount(app, "plugin-pane-disabled:dismiss")).toBeGreaterThanOrEqual(1);
    expect(probeCount(app, "plugin-pane-error:dismiss")).toBe(0);
  });

  test("a panel whose guest is gone from a loaded catalog asks to be dismissed; a block does not", async () => {
    const app = await openUnit(unit);
    expect(probeCount(app, "plugin-pane-missing:dismiss")).toBeGreaterThanOrEqual(1);
    expect(probeCount(app, "plugin-pane-missing-block:dismiss")).toBe(0);
  });

  test("a ready frame fills its pane, on the surface background in a panel and transparent in the status header", async () => {
    const app = await openUnit(unit);
    const pane = app.layout("id:plugin-pane-ready")!;
    expect({ width: pane.width, height: pane.height }).toEqual({ width: 360, height: 160 });
    expect(app.viewStyle("id:plugin-pane-ready-status")?.backgroundColor ?? null).toBeNull();
    expect(app.viewStyle("id:plugin-pane-ready")?.backgroundColor ?? null).not.toBeNull();
  });

  test("while the catalog loads, a pane without its guest draws nothing", async () => {
    const app = await openUnit(unit, {}, { catalog: "loading" });
    for (const { id } of pluginPaneStates) expect(app.count(`id:${id}`)).toBe(0);
  });
});
