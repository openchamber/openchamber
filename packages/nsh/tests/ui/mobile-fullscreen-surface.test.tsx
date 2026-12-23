import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mobileFullscreenSurfaceStates } from "../../src/ui/mobile-fullscreen-surface.states";
import interactions from "../../units/mobile-fullscreen-surface/interactions.json";
import reactDark from "../../units/mobile-fullscreen-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-fullscreen-surface/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-fullscreen-surface";
const fullscreen = `${unit}-fullscreen`;

type ReferenceRow = { testID?: string | null; text?: string | null };

const outcomes = [
  { shown: true, probe: "open" },
  { shown: false, probe: "dismiss" },
  { shown: false, probe: "dismiss" },
  { shown: false, probe: "dismiss" },
  { shown: true },
  { shown: true, probe: "handled" },
  { shown: false, probe: "dismiss" },
  { shown: true, probe: "action" },
  { shown: false, probe: "dismiss" },
  { shown: false, probe: "dismiss" },
] as const;

describe("MobileFullscreenSurface", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`fullscreen matches React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${fullscreen}-body`);
      expect(react.nodes.some((node: ReferenceRow) => node.testID === fullscreen)).toBe(true);
      expect(react.nodes.some((node: ReferenceRow) => node.testID === `${fullscreen}-title` && Boolean(node.text))).toBe(true);
      for (const node of react.nodes) {
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  for (const state of mobileFullscreenSurfaceStates) {
    test(`shows the selected surface variant: ${state.id}`, async () => {
      const app = await openUnit(state.id);
      if (!state.open) {
        expect(app.count(`id:${state.id}`)).toBe(0);
        return;
      }
      await app.waitFor(`id:${state.id}`);
      const { height } = reactLight.root;
      const surface = reactLight.nodes.find((node: { testID: string | null }) => node.testID === fullscreen);
      expect(app.layout(`id:${state.id}`)?.height).toBe(state.variant === "dialog" ? Math.min(height * 0.88, 860) : height);
      expectReactBox({ id: state.id, fill: app.viewStyle(`id:${state.id}`)?.backgroundColor ?? null }, { id: state.id, fill: surface?.background });
      expect(app.count(`id:${state.id}-backdrop`)).toBe(state.variant === "dialog" ? 1 : 0);
      expect(app.count(`id:${state.id}-close`)).toBe(state.headerless ? 0 : 1);
      if (state.empty) {
        expect(app.count(`id:${state.id}-body`)).toBe(0);
      } else {
        await app.waitFor(`id:${state.id}-body`);
      }
    });
  }

  for (const [index, interaction] of interactions.entries()) {
    test(interaction.id, async () => {
      const app = await openUnit(interaction.from, { platform: "linux" });
      for (const step of interaction.steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
      }
      const outcome = outcomes[index];
      expect(app.count(`id:${interaction.from}`)).toBe(outcome.shown ? 1 : 0);
      expect(probeCount(app, `${interaction.from}-dismiss`)).toBe(outcome.shown ? 0 : 1);
      if ("probe" in outcome) expect(probeCount(app, `${interaction.from}-${outcome.probe}`)).toBe(1);
    });
  }

  test("the modal and each button have accessible names, and a disabled button does not press", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${fullscreen}-body`);
    expect(app.accessibility("role:dialog[Machines]")).toMatchObject({ role: "dialog", name: "Machines" });
    expect(app.accessibility(`id:${fullscreen}-close`)).toMatchObject({ role: "button", name: "Close", disabled: false });
    expect(app.accessibility(`id:${fullscreen}-trailing`)).toMatchObject({ role: "button", name: "Update", disabled: false });
    expect(app.accessibility(`id:${fullscreen}-action`)).toMatchObject({ role: "button", name: "Scan QR code", disabled: false });
    expect(app.accessibility(`id:${fullscreen}-disabled`)).toMatchObject({ role: "button", name: "Advanced", disabled: true });
    await app.press(`id:${fullscreen}-trailing`);
    await app.press(`id:${fullscreen}-action`);
    await expect(app.press(`id:${fullscreen}-disabled`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${fullscreen}-trailing`)).toBe(1);
    expect(probeCount(app, `${fullscreen}-action`)).toBe(1);
    expect(probeCount(app, `${fullscreen}-disabled`)).toBe(0);
    expect(probeCount(app, `${fullscreen}-dismiss`)).toBe(0);
  });

  test("leaves Escape to the input method while composing", async () => {
    const id = `${unit}-field`;
    const app = await openUnit(id);
    await app.waitFor(`id:${id}-field`);
    await app.compose("label:Server URL", "mo");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id}-dismiss`)).toBe(0);
    await app.compose("label:Server URL", "");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${id}-dismiss`)).toBe(1);
  });

  test("returns focus to the opener after dismissal", async () => {
    const id = `${unit}-closed`;
    const app = await openUnit(id);
    expect(app.accessibility(`id:${id}-open`)).toMatchObject({ role: "button", name: "Mobile navigation" });
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${id}-body`);
    await app.keyboard.press("escape");
    expect(app.count(`id:${id}`)).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(`id:${id}-body`);
    expect(probeCount(app, `${id}-open`)).toBe(2);
  });
});
