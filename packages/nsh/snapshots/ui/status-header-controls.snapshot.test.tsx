import os from "os";
import { expect, test } from "nsh/test";

import { statusHeaderControlsStates } from "../../src/ui/status-header-controls.states";
import { headless, openUnit, probeCount } from "../../tests/helpers/open-unit";
import inline from "../../units/status-header-controls/react.light.layout.json";
import below from "../../units/status-header-controls/react.desktop-below-rest.light.layout.json";
import touchInline from "../../units/status-header-controls/react.touch-inline-rest.light.layout.json";
import touchBelow from "../../units/status-header-controls/react.touch-below-rest.light.layout.json";
import inlineMenu from "../../units/status-header-controls/react.desktop-inline-menu-open.light.layout.json";
import belowMenu from "../../units/status-header-controls/react.desktop-below-menu-open.light.layout.json";
import touchInlineMenu from "../../units/status-header-controls/react.touch-inline-menu-open.light.layout.json";
import touchBelowMenu from "../../units/status-header-controls/react.touch-below-menu-open.light.layout.json";
import inlineTip from "../../units/status-header-controls/react.desktop-inline-hover-refresh.light.layout.json";
import belowTip from "../../units/status-header-controls/react.desktop-below-hover-refresh.light.layout.json";
import touchInlineTip from "../../units/status-header-controls/react.touch-inline-long-press.light.layout.json";
import touchBelowTip from "../../units/status-header-controls/react.touch-below-long-press.light.layout.json";

const unit = "status-header-controls";
const reference = {
  "desktop-inline": { rest: inline, menu: inlineMenu, tip: inlineTip },
  "desktop-below": { rest: below, menu: belowMenu, tip: belowTip },
  "touch-inline": { rest: touchInline, menu: touchInlineMenu, tip: touchInlineTip },
  "touch-below": { rest: touchBelow, menu: touchBelowMenu, tip: touchBelowTip },
};

for (const scheme of ["light", "dark"] as const) {
  for (const state of statusHeaderControlsStates) {
    test(`${state.id} interaction captures in ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme, width: 360, height: 280 }, { case: state.id });
      expect(app.layout("id:fixture")).toMatchObject({ width: 360, height: 280, clipped: false });
      if (headless(app)) return;
      const refresh = `id:${state.id}-refresh`;
      const scope = `id:${state.id}-scope`;
      const current = `${scope}-option-current`;
      const all = `${scope}-option-all`;
      const tooltip = `id:${state.id}-tooltip`;
      const shot = async (phase: string) => {
        await app.wait(300);
        const frames = reference[state.id];
        const nodes = phase === "rest" ? frames.rest.nodes
          : phase === "menu-open" ? frames.menu.nodes.filter(node => /-option-(current|all)$/.test(node.testID))
          : phase === "hover-refresh" || phase === "long-press" ? frames.tip.nodes.filter(node => node.testID.endsWith("-tooltip"))
          : [];
        for (const node of nodes) {
          const box = app.layout(`id:${node.testID}`);
          if (!box) throw new Error(`Missing ${node.testID} during ${phase}`);
          for (const dimension of ["x", "y", "width", "height"] as const) {
            if (Math.abs(box[dimension] - node.bounds[dimension]) > 1) {
              throw new Error(`${phase} ${node.testID}.${dimension}: expected ${node.bounds[dimension]}, received ${box[dimension]}`);
            }
          }
        }
        const suffix = state.id === "desktop-inline" && phase === "rest" ? "" : `.${state.id}-${phase}`;
        await app.screenshot(`units/${unit}/${os.platform()}${suffix}.${scheme}.png`);
      };

      await shot("rest");
      if (state.touch) {
        await app.longPress(`${refresh}-anchor`);
        await app.waitFor(tooltip);
        await shot("long-press");
        await app.waitFor(tooltip, { state: "gone" });
        await shot("long-press-released");
        expect(probeCount(app, '["refresh"]')).toBe(0);
      } else {
        await app.keyboard.press("tab");
        await app.waitFor(tooltip);
        await shot("focus-refresh");
        await app.keyboard.press("enter");
        expect(probeCount(app, '["refresh"]')).toBe(1);
        await shot("key-activate");
        await app.keyboard.press("tab");
        await app.keyboard.press("enter");
        await app.waitFor(current);
        await shot("menu-key");
        await app.keyboard.press("escape");
        await app.waitFor(current, { state: "gone" });
        await shot("menu-escape");
        await app.hover(refresh);
        await app.waitFor(tooltip);
        await shot("hover-refresh");
        await app.hover(scope);
        await app.waitUntil(() => app.texts().includes("Repository scope"));
        await shot("hover-scope");
      }
      await app.press(refresh);
      expect(probeCount(app, '["refresh"]')).toBe(state.touch ? 1 : 2);
      await shot("activated");
      await app.press(scope);
      await app.waitFor(all);
      await shot("menu-open");
      if (!state.touch) {
        await app.hover(all);
        await shot("menu-highlight");
      }
      await app.press(all);
      expect(probeCount(app, '["scope","all"]')).toBe(1);
      expect(app.accessibility(all)?.checked).toBe("true");
      await shot("selected");
    });
  }
}
