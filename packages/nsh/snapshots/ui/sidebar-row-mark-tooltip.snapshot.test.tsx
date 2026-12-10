import { expect, test } from "nsh/test";

import {
  sidebarRowMarkTooltipFixture as fixture,
  sidebarRowMarkTooltipStates as states,
} from "../../src/ui/sidebar-row-mark-tooltip.states";
import { headless, openUnit, probeCount } from "../../tests/helpers/open-unit";
import reactChanged from "../../units/sidebar-row-mark-tooltip/react.changed-label.light.layout.json";
import reactHover from "../../units/sidebar-row-mark-tooltip/react.hover.light.layout.json";
import react from "../../units/sidebar-row-mark-tooltip/react.light.layout.json";

const suffixes = {
  closed: "",
  hover: ".hover",
  "keyboard-focus": ".focus",
  "leave-focus": ".focus-exit",
  "changed-label": ".changed-label",
  "child-acts": ".child-action",
  "top-placement": ".top-placement",
} satisfies Record<(typeof states)[number]["id"], string>;

const unit = "sidebar-row-mark-tooltip";
const trigger = `id:${fixture.triggerId}`;
const popup = `id:${fixture.popupId}`;
const labels = {
  "initial-label": reactHover.nodes.find((node) => node.testID === fixture.popupId)!.text!,
  "changed-label": reactChanged.nodes.find((node) => node.testID === fixture.popupId)!.text!,
};

for (const scheme of ["light", "dark"] as const) {
  for (const state of states) {
    test(`${unit} ${state.id}, ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      if (headless(app)) return;
      const root = app.layout("id:fixture")!;
      await app.setViewport(Math.ceil(Math.max(root.width, react.root.width)), Math.ceil(react.root.height));

      for (const action of state.actions) {
        switch (action) {
          case "hover-trigger":
            await app.hover(trigger);
            await app.waitUntil(() => app.shows(popup));
            break;
          case "tab-to-trigger":
            await app.keyboard.press("tab");
            await app.waitUntil(() => app.shows(popup));
            break;
          case "tab-to-next":
            await app.keyboard.press("tab");
            break;
          case "change-label-key":
            await app.keyboard.press(fixture.changeLabelKey.toLowerCase());
            break;
          case "click-trigger":
            await app.press(trigger);
            break;
        }
      }

      await app.wait(300);
      expect(app.shows(popup)).toBe(state.expected.popup !== "absent");
      if (state.expected.popup !== "absent") expect(app.texts()).toContain(labels[state.expected.popup]);
      expect(probeCount(app, "row-mark-press")).toBe(state.expected.activations);
      if ("gap" in state.expected) {
        const tip = app.layout(popup)!;
        expect(app.layout(trigger)!.y - tip.y - tip.height).toBe(state.expected.gap);
      }
      await app.screenshot(`units/${unit}/linux${suffixes[state.id]}.${scheme}.png`);
    });
  }
}
