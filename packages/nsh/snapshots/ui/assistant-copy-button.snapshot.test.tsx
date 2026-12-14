import { expect, test } from "nsh/test";

import { assistantCopyButtonIds, assistantCopyButtonStates } from "../../src/ui/assistant-copy-button.states";
import { headless, openUnit, probeCount } from "../../tests/helpers/open-unit";
import react from "../../units/assistant-copy-button/react.light.layout.json";

const unit = "assistant-copy-button";
const away = "id:assistant-copy-away";
const [buttonRef, iconRef] = react.nodes;

for (const colorScheme of ["light", "dark"] as const) {
  for (const state of assistantCopyButtonStates) {
    const name = state.id.slice("assistant-copy-".length);
    test(`${unit} ${name}, ${colorScheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme }, { state: state.id });
      if (headless(app)) return;
      await app.setViewport(react.root.width, react.root.height);

      const ids = assistantCopyButtonIds(state.id);
      const button = `id:${ids.button}`;
      const icon = `id:${ids.icon}`;
      const tooltip = `id:${ids.tooltip}`;
      const shoot = (suffix: string) => {
        expect(app.layout("id:fixture")).toMatchObject({ width: react.root.width, height: react.root.height });
        if (app.shows(button)) {
          expect(app.layout(button)).toMatchObject(buttonRef.bounds);
          expect(app.layout(icon)).toMatchObject(iconRef.bounds);
        }
        if (app.shows(tooltip)) {
          expect(app.layout(tooltip)).toMatchObject({ y: 6, height: 32 });
          expect(app.texts()).toContain("Copy answer");
        }
        return app.screenshot(`units/${unit}/linux${suffix}.${colorScheme}.png`);
      };
      const copyAndMoveAway = async () => {
        await app.press(button);
        await app.hover(away);
      };

      switch (name) {
        case "hover":
          await app.hover(button);
          await app.waitFor(tooltip);
          break;
        case "focus":
        case "blur":
        case "success":
        case "feedback-timeout":
          await app.keyboard.press("tab");
          await app.waitFor(tooltip);
          if (name === "success" || name === "feedback-timeout") await app.keyboard.press("return");
          if (name === "feedback-timeout") await app.wait(2100);
          if (name === "blur" || name === "feedback-timeout") await app.keyboard.press("tab");
          break;
        case "touch-tooltip":
          await app.dragAndHold(button, { x: 0 });
          await app.wait(900);
          expect(app.shows(tooltip)).toBe(true);
          expect(probeCount(app, "copy-message")).toBe(0);
          await shoot(".touch-tooltip");
          await app.drop();
          await app.wait(300);
          expect(app.shows(tooltip)).toBe(true);
          expect(probeCount(app, "copy-message")).toBe(0);
          await shoot(".touch-tooltip-released");
          return;
        case "false":
        case "touch-hint":
        case "touch-timeout":
        case "text-cleared":
        case "text-restored":
        case "unmounted":
        case "remounted":
          await copyAndMoveAway();
          if (name === "touch-timeout") await app.wait(2100);
          if (name === "text-cleared" || name === "text-restored") {
            await app.host.send("assistant-copy.phase", "no-text");
          }
          if (name === "unmounted" || name === "remounted") {
            await app.host.send("assistant-copy.phase", "unmounted");
          }
          if (name === "text-restored" || name === "remounted") {
            await app.host.send("assistant-copy.phase", "ready");
          }
          break;
      }

      await app.wait(300);
      const hasButton = name !== "unmounted";
      const enabled = hasButton && name !== "absent-text" && name !== "text-cleared";
      const copied = !["idle", "absent-text", "hover", "focus", "blur"].includes(name);
      expect(app.shows(button)).toBe(hasButton);
      if (hasButton) expect(app.enabled(button)).toBe(enabled);
      expect(app.shows(tooltip)).toBe(name === "hover" || name === "focus");
      expect(probeCount(app, "copy-message")).toBe(copied ? 1 : 0);
      await shoot(name === "idle" ? "" : `.${name}`);
    });
  }
}
