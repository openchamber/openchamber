import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { contextPanelStates } from "../../src/ui/context-panel.states";
import reactDark from "../../units/context-panel/react.dark.layout.json";
import reactLight from "../../units/context-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...contextPanelStates];

describe("ContextPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("context-panel", { colorScheme: scheme, width: 620, height: 4200 });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id)!;
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("context-panel", { width: 620, height: 4200 });
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("selects a browser tab once and closes its own panel", async () => {
    const app = await openUnit("context-panel", { width: 620, height: 4200 });
    const tab = "id:context-panel-browser-tabs-browser-two";
    const close = "id:context-panel-browser-close";
    expect(app.accessibility(tab)?.role).toBe("tab");
    await app.press(tab);
    await app.waitUntil(() => probeCount(app, "context-panel-browser:select:browser-two") === 1);
    expect(app.accessibility(tab)?.selected).toBe(true);
    expect(app.accessibility(close)?.role).toBe("button");
    expect(app.accessibility(close)?.name).toBe("Close panel");
    await app.press(close);
    await app.waitUntil(() => probeCount(app, "context-panel-browser:close") === 1);
    await app.waitFor("id:context-panel-browser-card", { state: "gone" });
    expect(app.shows("id:context-panel-files-card")).toBe(true);
  });

  test("has a named resize separator outside the centered window only", async () => {
    const app = await openUnit("context-panel", { width: 620, height: 4200 });
    expect(app.accessibility("id:context-panel-browser-resize")?.role).toBe("adjustable");
    expect(app.count("id:context-panel-center-resize")).toBe(0);
  });
});
