import { expectReactBox } from "../helpers/react-box";
import { effortsInSmallLetters, expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { MODEL_CONTROLS_FRAME, modelControlsStates } from "../../src/ui/model-controls.states";
import reactDark from "../../units/model-controls/react.dark.layout.json";
import reactLight from "../../units/model-controls/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { openUnit, probeCount } from "../helpers/open-unit";

const frame = { width: 1280, height: Math.max(800, MODEL_CONTROLS_FRAME.height) };
const parts = ["model-trigger", "model-label", "variant-trigger", "variant-label", "agent-trigger", "agent-label"];

describe("ModelControls", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height, ${scheme}`, async () => {
      const app = await openUnit("model-controls", { ...frame, colorScheme: scheme });
      for (const { id } of modelControlsStates) {
        for (const part of parts) {
          const testID = `${id}-${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height }, { testID, height: expected.bounds.height });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("model-controls", frame);
    expectReactTexts(app, effortsInSmallLetters(reactLight.nodes, modelControlsStates));
  });

  test("the store state shows its model, effort and agent", async () => {
    const app = await openUnit("model-controls", frame);
    const texts = app.texts();
    expect(texts).toContain("GPT-5.5");
    expect(texts).toContain("high");
    expect(texts).toContain("Build");
  });

  for (const [button, other] of [["model", "agent"], ["agent", "model"]] as const) {
    test(`the ${button}'s card stays while the pointer is on it and closes when the pointer leaves`, async () => {
      const app = await openUnit("model-controls", { ...frame, clock: {} });
      const card = `id:model-controls-store-${button}-card`;
      await app.hover(`id:model-controls-store-${button}-trigger`);
      await app.clock?.runFor(500);
      expect(app.shows(card)).toBe(false);
      await app.clock?.runFor(150);
      expect(app.shows(card)).toBe(true);
      await app.hover(card);
      await app.clock?.runFor(1000);
      expect(app.shows(card)).toBe(true);
      await app.hover(`id:model-controls-store-${other}-trigger`);
      await app.clock?.runFor(300);
      expect(app.shows(card)).toBe(false);
    });

    test(`the ${button}'s card opens while the keyboard's focus is on its button`, async () => {
      const app = await openUnit("model-controls", { ...frame, clock: {} });
      const card = `id:model-controls-store-${button}-card`;
      for (let step = 0; step < 30 && !app.shows(card); step++) {
        await app.keyboard.press("tab");
        await app.clock?.runFor(50);
      }
      expect(app.shows(card)).toBe(true);
      await app.keyboard.press("tab");
      await app.clock?.runFor(300);
      expect(app.shows(card)).toBe(false);
    });
  }

  test("a selection shows its own model, effort and agent", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.accessibility("id:model-controls-selection-agent-trigger")?.label).toBe("Plan");
    expect(app.texts()).toContain("max");
  });

  test("a model without efforts has no effort control", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.count("id:model-controls-no-variants-variant-trigger")).toBe(0);
    expect(app.count("id:model-controls-no-variants-model-trigger")).toBe(1);
  });

  test("a narrowing row drops the model name, then the agent name, then the effort, as React's container rules do", async () => {
    const app = await openUnit("model-controls", frame);
    const shown = (id: string) => Object.fromEntries(["model-label", "variant-trigger", "variant-label", "agent-trigger", "agent-label"].map((part) => [part, app.shows(`id:${id}-${part}`)]));
    expect(shown("model-controls-store")).toEqual({ "model-label": true, "variant-trigger": true, "variant-label": true, "agent-trigger": true, "agent-label": true });
    expect(shown("model-controls-no-model-label")).toEqual({ "model-label": false, "variant-trigger": true, "variant-label": true, "agent-trigger": true, "agent-label": true });
    expect(shown("model-controls-collapsed")).toEqual({ "model-label": false, "variant-trigger": true, "variant-label": true, "agent-trigger": true, "agent-label": false });
    expect(shown("model-controls-agent-icon-only")).toEqual({ "model-label": false, "variant-trigger": false, "variant-label": false, "agent-trigger": true, "agent-label": false });
    expect(app.shows("id:model-controls-collapsed-model-trigger")).toBe(true);
  });

  test("agent only shows just the agent", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.count("id:model-controls-agent-only-model-trigger")).toBe(0);
    expect(app.count("id:model-controls-agent-only-agent-trigger")).toBe(1);
  });

  test("the model menu fits the room beside its button: search, list and hints stay inside the window", async () => {
    const height = 480;
    const app = await openUnit("model-controls", { width: 1280, height });
    await app.press("id:model-controls-store-model-trigger");
    await app.waitFor("id:model-controls-store-model-picker-search");
    const search = app.layout("id:model-controls-store-model-picker-search");
    const footer = app.layout("id:model-controls-store-model-picker-footer");
    const clip = app.layout("id:model-controls-store-model-picker");
    expect(search).not.toBeNull();
    expect(footer).not.toBeNull();
    if (!search || !footer) return;
    expect(search.y).toBeGreaterThanOrEqual(0);
    expect(clip?.y).toBeGreaterThanOrEqual(0);
    expect(footer.y + footer.height).toBeLessThanOrEqual((clip?.y ?? 0) + (clip?.height ?? 0));
    expect((clip?.y ?? 0) + (clip?.height ?? 0)).toBeLessThanOrEqual(height);
  });

  test("the agent menu lists favorites first and picks once", async () => {
    const app = await openUnit("model-controls", frame);
    await app.press("id:model-controls-store-agent-trigger");
    await app.waitFor("id:model-controls-store-agent-plan");
    expect(app.texts()).toContain("FAVORITES");
    await app.press("id:model-controls-store-agent-build");
    expect(probeCount(app, "model-controls-store:agent:build")).toBe(1);
  });

  test("the agent search narrows the list and Return picks the top match", async () => {
    const app = await openUnit("model-controls", frame);
    await app.press("id:model-controls-store-agent-trigger");
    await app.type("id:model-controls-store-agent-search", "перев");
    expect(app.count("id:model-controls-store-agent-build")).toBe(0);
    await app.submit("id:model-controls-store-agent-search");
    expect(probeCount(app, "model-controls-store:agent:review")).toBe(1);
  });

  test("ArrowDown in the agent search moves the focus into the list, as React's agent menu does", async () => {
    const app = await openUnit("model-controls", frame);
    await app.press("id:model-controls-store-agent-trigger");
    await app.waitFor("id:model-controls-store-agent-search");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    expect(probeCount(app, "model-controls-store:agent:plan")).toBe(1);
  });

  test("the triggers are buttons named by what they show", async () => {
    const app = await openUnit("model-controls", frame);
    const model = app.accessibility("id:model-controls-store-model-trigger");
    expect({ role: model?.role, label: model?.label }).toEqual({ role: "button", label: "GPT-5.5" });
    expect(app.accessibility("id:model-controls-store-variant-trigger")?.label).toBe("Thinking: High");
  });
  test("a model missing from the loaded catalog is marked and named so", async () => {
    const app = await openUnit("model-controls", frame);
    const trigger = app.accessibility("id:model-controls-model-missing-model-trigger");
    expect(trigger?.role).toBe("button");
    expect(trigger?.label).toBe(t("chat.modelControls.modelUnavailable", { model: "GPT-4 Retired" }));
    expect(app.count("id:model-controls-model-missing-variant-trigger")).toBe(0);
  });

  test("an agent missing from the catalog is marked and named so", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.accessibility("id:model-controls-agent-missing-agent-trigger")?.label).toBe(
      t("chat.modelControls.agentUnavailable", { agent: "ghost-agent" }),
    );
    expect(app.accessibility("id:model-controls-store-agent-trigger")?.label).toBe("Build");
  });

  test("Auto shows the Auto model and neither effort nor agent", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.accessibility("id:model-controls-auto-model-trigger")?.label).toBe(t("chat.modelControls.autoModel"));
    expect(app.count("id:model-controls-auto-variant-trigger")).toBe(0);
    expect(app.count("id:model-controls-auto-agent-trigger")).toBe(0);
  });

  test("a folder whose catalog has not loaded still names its selection and has no effort", async () => {
    const app = await openUnit("model-controls", frame);
    expect(app.count("id:model-controls-loading-variant-trigger")).toBe(0);
    expect(app.count("id:model-controls-loading-frame >> text:GPT-5.5 mini")).toBe(1);
    expect(app.accessibility("id:model-controls-loading-agent-trigger")?.label).toBe("Build");
    expect(app.texts()).not.toContain(t("common.loading"));
  });

  test("Escape closes the agent menu without a pick", async () => {
    const app = await openUnit("model-controls", frame);
    await app.press("id:model-controls-store-agent-trigger");
    await app.waitFor("id:model-controls-store-agent-plan");
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:model-controls-store-agent-plan") === 0);
    expect(probeCount(app, "model-controls-store:agent:plan")).toBe(0);
    expect(probeCount(app, "model-controls-store:agent:build")).toBe(0);
  });
});
