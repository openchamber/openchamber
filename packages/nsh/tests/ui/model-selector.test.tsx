import { expectReactBox } from "../helpers/react-box";
import { effortsInSmallLetters, expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { modelSelectorStates } from "../../src/ui/model-selector.states";
import reactDark from "../../units/model-selector/react.dark.layout.json";
import reactLight from "../../units/model-selector/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...modelSelectorStates];
const trigger = (id: string) => `id:${id}-trigger`;

describe("ModelSelector", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("model-selector", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-trigger`);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(trigger(id))?.height, fill: app.viewStyle(trigger(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("model-selector");
    expectReactTexts(app, effortsInSmallLetters(reactLight.nodes, states));
  });

  test("the trigger names the selected model from the catalog, or its ID when the catalog lacks it", async () => {
    const app = await openUnit("model-selector");
    expect(app.accessibility(trigger("model-selector-base"))?.label).toBe("Claude Sonnet");
    expect(app.texts()).toContain("Claude Sonnet");
    expect(app.texts()).toContain("claude-retired-2024");
    expect(app.accessibility(trigger("model-selector-base"))?.role).toBe("button");
  });

  test("with nothing selected the trigger shows the placeholder, React's 'Not selected' by default", async () => {
    const app = await openUnit("model-selector");
    expect(app.accessibility(trigger("model-selector-not-selected"))?.label).toBe("Not selected");
    expect(app.accessibility(trigger("model-selector-placeholder"))?.label).toBe("Inherit from the session");
    expect(app.shows("id:model-selector-not-selected-mark")).toBe(true);
  });

  test("the auto model shows its own name", async () => {
    const app = await openUnit("model-selector");
    expect(app.accessibility(trigger("model-selector-auto"))?.label).toBe("Auto");
  });

  test("compact shows only the mark: no label and no chevron", async () => {
    const app = await openUnit("model-selector");
    expect(app.count("id:model-selector-compact-label")).toBe(0);
    expect(app.count("id:model-selector-compact-chevron")).toBe(0);
    expect(app.shows("id:model-selector-compact-mark")).toBe(true);
    expect(app.count("id:model-selector-variant-compact-variant")).toBe(0);
  });

  test("a model with thinking levels gets the level trigger, the chevron moves to it, and its name says the level", async () => {
    const app = await openUnit("model-selector");
    expect(app.count("id:model-selector-variant-chevron")).toBe(0);
    expect(app.shows("id:model-selector-variant-variant-chevron")).toBe(true);
    expect(app.accessibility("id:model-selector-variant-variant")?.label).toBe("Thinking: High");
    expect(app.texts()).toContain("high");
    expect(app.accessibility("id:model-selector-variant-default-variant")?.label).toBe("Thinking: Default");
    expect(app.count("id:model-selector-base-variant")).toBe(0);
  });

  test("disabled: both triggers are disabled and a press opens nothing", async () => {
    const app = await openUnit("model-selector");
    expect(app.enabled(trigger("model-selector-disabled"))).toBe(false);
    expect(app.accessibility(trigger("model-selector-disabled"))?.disabled).toBe(true);
    expect(app.enabled("id:model-selector-disabled-variant")).toBe(false);
    expect(app.viewStyle(trigger("model-selector-disabled"))?.opacity).toBe(Math.fround(0.6));
    expect(app.viewStyle("id:model-selector-disabled-variant")?.opacity).toBe(Math.fround(0.6));
    await pressDisabled(app, trigger("model-selector-disabled"));
    expect(app.count("id:model-selector-disabled-picker")).toBe(0);
  });

  test("the list leaves out models hidden in Settings", async () => {
    const app = await openUnit("model-selector", {}, { hiddenModel: "openai/gpt-5" });
    await app.press(trigger("model-selector-base"));
    await app.waitFor("id:model-selector-base-picker-row-provider-anthropic-claude-opus");
    expect(app.count("id:model-selector-base-picker-row-provider-openai-gpt-5")).toBe(0);
  });

  test("a press opens the model list, Escape closes it", async () => {
    const app = await openUnit("model-selector");
    await app.press(trigger("model-selector-base"));
    await app.waitFor("id:model-selector-base-picker");
    expect(app.accessibility(trigger("model-selector-base"))?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.count("id:model-selector-base-picker")).toBe(0);
    expect(probeCount(app, "change:model-selector-base:anthropic/claude-sonnet")).toBe(0);
  });

  test("Enter on the focused trigger opens the list", async () => {
    const app = await openUnit("model-selector");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor("id:model-selector-base-picker");
  });

  test("a trigger tooltip shows on hover", async () => {
    const app = await openUnit("model-selector");
    await app.hover(trigger("model-selector-tooltip"));
    await app.waitFor("text:Model for this agent");
  });
});

describe("ModelSelector while the catalog loads", () => {
  test("nothing selected: a spinner and 'Loading...', disabled", async () => {
    const app = await openUnit("model-selector-loading");
    expect(app.shows("id:model-selector-pending-status-icon")).toBe(true);
    expect(app.accessibility(trigger("model-selector-pending"))?.label).toBe("Loading...");
    expect(app.enabled(trigger("model-selector-pending"))).toBe(false);
    expect(app.count("id:model-selector-pending-compact-label")).toBe(0);
  });

  test("a selected model is shown already, by its ID until the catalog names it", async () => {
    const app = await openUnit("model-selector-loading");
    expect(app.accessibility(trigger("model-selector-pending-selected"))?.label).toBe("claude-sonnet");
    expect(app.enabled(trigger("model-selector-pending-selected"))).toBe(false);
  });

  test("unavailable: the warning icon and 'Unavailable'", async () => {
    const app = await openUnit("model-selector-unavailable");
    expect(app.accessibility(trigger("model-selector-pending"))?.label).toBe("Unavailable");
    expect(app.shows("id:model-selector-pending-status-icon")).toBe(true);
  });
});

describe("ModelSelector on a phone", () => {
  test("the trigger opens the model sheet titled by React's title", async () => {
    const app = await openUnit("model-selector-mobile");
    await app.press(trigger("model-selector-mobile"));
    await app.waitFor("id:model-selector-mobile-panel");
    expect(app.texts()).toContain("Select model");
  });

  test("disabled: the trigger opens nothing", async () => {
    const app = await openUnit("model-selector-mobile");
    expect(app.enabled(trigger("model-selector-mobile-disabled"))).toBe(false);
    await pressDisabled(app, trigger("model-selector-mobile-disabled"));
    expect(app.count("id:model-selector-mobile-disabled-panel")).toBe(0);
  });

  test("nothing selected shows the placeholder", async () => {
    const app = await openUnit("model-selector-mobile");
    expect(app.accessibility(trigger("model-selector-mobile-not-selected"))?.label).toBe("Not selected");
  });
});
