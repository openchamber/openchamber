import { expect, test } from "nsh/test";

import {
  directoryActionIndicatorFixture as fixture,
  directoryActionIndicatorPhases as phases,
  directoryActionIndicatorTooltipStates as tooltips,
} from "../../src/ui/directory-action-indicator.states";
import { headless, openUnit } from "../../tests/helpers/open-unit";
import react from "../../units/directory-action-indicator/react.light.layout.json";

const { project, worktree } = fixture.directories;
const mark = `id:${project.markId}`;
const popup = `id:${project.popupId}`;

for (const scheme of ["light", "dark"] as const) {
  for (const phase of phases) {
    test(`directory action ${phase.id}, ${scheme}`, async () => {
      const app = await openUnit(fixture.id, { platform: "linux", colorScheme: scheme }, { phase: phase.id });
      if (headless(app)) return;
      await app.setViewport(react.root.width, react.root.height);
      expect(app.shows(mark)).toBe(phase.project);
      expect(app.shows(`id:${worktree.markId}`)).toBe(phase.worktree);
      expect(app.shows(popup)).toBe(false);
      const suffix = phase.id === fixture.initialPhase ? "" : `.${phase.id}`;
      await app.screenshot(`units/${fixture.id}/linux${suffix}.${scheme}.png`);
    });
  }

  for (const state of tooltips) {
    if (state.id.startsWith("touch-")) continue;
    test(`directory action ${state.id}, ${scheme}`, async () => {
      const app = await openUnit(fixture.id, { platform: "linux", colorScheme: scheme }, { phase: state.phase });
      if (headless(app)) return;
      await app.setViewport(react.root.width, react.root.height);
      for (const step of state.steps) {
        switch (step) {
          case "hover-mark":
            await app.hover(mark);
            await app.waitFor(popup);
            break;
          case "move-off":
            await app.hover("id:fixture");
            break;
          case "press-escape":
            await app.keyboard.press("escape");
            break;
          case "press-tab":
            await app.keyboard.press("tab");
            break;
        }
      }
      await app.wait(700);
      expect(app.shows(popup)).toBe(state.popup === "project");
      await app.screenshot(`units/${fixture.id}/linux.${state.id}.${scheme}.png`);
    });
  }
}
