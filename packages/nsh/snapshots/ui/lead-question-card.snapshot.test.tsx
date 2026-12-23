import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  leadQuestionCardFixture as fixture,
  leadQuestionCardPart as part,
  leadQuestionCardStates as states,
  type LeadQuestionCardAction,
} from "../../src/ui/lead-question-card.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import reactDark from "../../units/lead-question-card/react.dark.layout.json";
import reactLight from "../../units/lead-question-card/react.light.layout.json";

const unit = "lead-question-card";
const reference = { light: reactLight, dark: reactDark };
const tabStops = ["title-toggle", "option:keep", "option:drop", "option:ask", "note-toggle"].map((name) => part("full", name));

async function play(app: App, action: LeadQuestionCardAction) {
  switch (action.do) {
    case "hover":
      await app.hover(`id:${action.target}`);
      return;
    case "click":
      if (app.enabled(`id:${action.target}`)) await app.press(`id:${action.target}`);
      else await expect(app.press(`id:${action.target}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      return;
    case "tab-to":
      for (let stop = 0; stop <= tabStops.indexOf(action.target); stop += 1) await app.keyboard.press("tab");
      return;
    case "press":
      await app.keyboard.press(action.key === " " ? "space" : "enter");
      return;
    case "type":
      await app.type(`id:${part("full", "note")}`, action.text);
      return;
    case "touch-hold":
    case "touch-release":
      return;
  }
}

for (const scheme of ["light", "dark"] as const) {
  for (const state of states.filter((candidate) => !candidate.actions.some((action) => action.do === "touch-hold"))) {
    test(`${unit} ${state.id}, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const root = app.layout("id:fixture");
      expect(root).not.toBe(null);
      if (!root) return;
      await app.setViewport(Math.ceil(Math.max(root.width, reference[scheme].root.width)), Math.ceil(Math.max(root.height, reference[scheme].root.height) + 80));

      for (const action of state.actions) await play(app, action);
      const target = state.waitFor?.match(/data-testid="([^"]+)"/)?.[1];
      if (target === fixture.tooltipId) await app.wait(600);
      else if (target) await app.waitFor(`id:${target}`);

      const shown = app.layout("id:fixture")!;
      await app.setViewport(Math.ceil(Math.max(shown.width, reference[scheme].root.width)), Math.ceil(shown.height));
      expect(app.layout("id:fixture")?.clipped).toBe(false);
      if (!headless(app)) await app.screenshot(`units/${unit}/macos${state.id === "rest" ? "" : `.${state.id}`}.${scheme}.png`);
    });
  }
}
