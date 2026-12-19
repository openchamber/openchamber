import { expectReactText } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { defaultBrowserSurfaceState, mobileBrowserSurfaceStates } from "../../src/ui/mobile-browser-surface.states";
import reactDark from "../../units/mobile-browser-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-browser-surface/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-browser-surface";

describe("MobileBrowserSurface", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the active fixture has the same frame and surface as React, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [defaultBrowserSurfaceState, `${defaultBrowserSurfaceState}-pane`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id: expected?.testID, height: expected.bounds.height,
          fill: expected.background,
        });
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expectReactText(texts, node.text);
    });
  }

  for (const state of mobileBrowserSurfaceStates) {
    test(state.id, async () => {
      const app = await openUnit(unit, {}, { state: state.id });
      const safe = state.previewIsolation === true;
      const pending = state.previewIsolation === null;
      const preparing = safe && state.draftSpace?.kind === "preparing";
      expect(app.count(`id:${state.id}-frame`)).toBe(1);
      expect(app.count(`id:${state.id}`)).toBe(pending ? 0 : 1);
      expect(app.count(`id:${state.id}-pane`)).toBe(safe && !preparing ? 1 : 0);
      expect(app.count(`id:${state.id}-unsafe`)).toBe(!safe && !pending ? 1 : 0);
      if (preparing) expect(app.texts()).toContain("Preparing isolated space…");
      if (!safe || preparing) expect(probeCount(app, `${state.id}:back:set`)).toBe(0);
      if (!safe && !pending) expect(app.texts()).toContain("Pages can't be shown safely with this phone's Android System WebView. Update it in Google Play.");
    });
  }
});
