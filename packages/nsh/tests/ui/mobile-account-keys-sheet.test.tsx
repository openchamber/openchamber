import { describe, expect, test } from "nsh/test";

import { mobileAccountKeysSheetStates } from "../../src/ui/mobile-account-keys-sheet.states";
import { ENTER_DELAY_MS, ENTER_DURATION_MS } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import interactions from "../../units/mobile-account-keys-sheet/interactions.json";
import reactDark from "../../units/mobile-account-keys-sheet/react.dark.layout.json";
import reactLight from "../../units/mobile-account-keys-sheet/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceDump } from "../helpers/reference-a";

const unit = "mobile-account-keys-sheet";
const keys = [
  ["Escape", "escape"],
  ["Tab", "tab"],
  ["Enter", "return"],
  ["Space", "space"],
] as const;
const close = "id:panel-close";

function referenceFor(scheme: "light" | "dark"): ReferenceDump {
  return scheme === "light" ? reactLight : reactDark;
}

describe("MobileAccountKeysSheet", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`the default sheet has React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, clock: {} });
      await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS);
      const layout = referenceFor(scheme);
      for (const id of [`${unit}-setup`, "panel-overlay", "panel-sheet", "panel-header", "panel-title", "panel-close", "panel-content"]) {
        expect(layout.nodes.filter((node) => node.testID === id)).toHaveLength(1);
      }
      expectHeightsAndFills(app, layout);
      const texts = (scheme === "light" ? reactLight : reactDark).nodes.flatMap((node: { text?: string }) => node.text ? [node.text] : []);
      expect(texts.length).toBeGreaterThan(0);
      const actual = app.texts().join("");
      for (const text of texts) expect(actual).toContain(text);
    });
  }

  for (const state of mobileAccountKeysSheetStates) {
    test(`${state.id} renders the prompt and title for that state`, async () => {
      const app = await openUnit(unit, { width: state.width }, { state: state.id });
      expect(app.count(`id:${state.id}`)).toBe(1);
      if (!state.props.prompt) {
        expect(app.count("id:panel-overlay")).toBe(0);
        expect(app.count(close)).toBe(0);
        await app.keyboard.press("escape");
        expect(probeCount(app, "cancel")).toBe(0);
        return;
      }
      const title = state.locale === "ar" ? "أضف هذا الجهاز إلى حسابك للاتصال"
        : state.props.prompt.need === "setup" ? "Set up sync for your account to connect"
        : "Add this device to your account to connect";
      await app.waitFor("id:panel-title");
      expect(app.texts()).toContain(title);
      expect(app.accessibility(`label:${title}`)?.role).toBe("dialog");
      expect(app.accessibility("id:panel-title")?.role).toBe("header");
      expect(app.accessibility(close)).toMatchObject({
        role: "button",
        name: state.locale === "ar" ? "إغلاق" : "Close",
      });
      expect(app.accessibility(close)?.disabled).not.toBe(true);
      expect(app.layout("id:panel-sheet")?.width).toBe(Math.min(512, state.width));
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit, { clock: {} }, { state: interaction.from });
      await app.wait(ENTER_DELAY_MS + ENTER_DURATION_MS);
      let hovered = false;
      for (const step of interaction.steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) {
          expect(app.viewStyle(close)?.backgroundColor ?? null).toBeNull();
          await app.hover(`id:${step.hover}`);
          const fill = referenceFor("light").nodes.find((node) => node.testID === step.hover)?.states?.hover?.background;
          expect(fill).toBeTruthy();
          expectReactBox({ id: close, hover: app.viewStyle(close)?.backgroundColor ?? null }, { id: close, hover: fill });
          hovered = true;
        }
        if ("key" in step && step.key) {
          const key = keys.find(([name]) => name === step.key)?.[1];
          if (!key) throw new Error(`Unknown interaction key: ${step.key}`);
          await app.keyboard.press(key);
        }
      }
      if (hovered) {
        expect(app.count(close)).toBe(1);
        expect(probeCount(app, "cancel")).toBe(0);
      } else {
        expect(app.count("id:panel-overlay")).toBe(0);
        await app.keyboard.press("escape");
        expect(probeCount(app, "cancel")).toBe(1);
        expect(probeCount(app, "finish:false")).toBe(1);
        expect(probeCount(app, "finish:true")).toBe(0);
      }
    });
  }
});
