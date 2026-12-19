import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { generateInstanceId } from "../../src/ui/model-multi-select";
import { modelMultiSelectStates } from "../../src/ui/model-multi-select.states";
import reactDark from "../../units/model-multi-select/react.dark.layout.json";
import reactLight from "../../units/model-multi-select/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...modelMultiSelectStates];
const CHIPS = "model-multi-select-chips";

describe("ModelMultiSelect", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("model-multi-select", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("model-multi-select");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("instance ids are unique", () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateInstanceId()));
    expect(ids.size).toBe(50);
  });

  test("the add button is named and labelled, Add model by default", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.shows(`id:model-multi-select-empty-add >> text:${t("multirun.modelMultiSelect.actions.addModel")}`)).toBe(true);
    const single = app.accessibility("id:model-multi-select-single-add");
    expect({ role: single?.role, label: single?.label }).toEqual({ role: "button", label: "Change the model" });
    expect(app.texts()).toContain("Change model");
  });

  test("the validation line says how many models are needed until there are enough", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.texts()).toContain(t("multirun.modelMultiSelect.validation.minToMax", { min: 2, max: 4 }));
    expect(app.texts()).toContain(t("multirun.modelMultiSelect.validation.minOnly", { min: 1 }));
    expect(app.count(`id:${CHIPS}-validation`)).toBe(0);
  });

  test("chips number repeated models and fall back to provider/model without a display name", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.texts()).toContain("Claude Sonnet (1)");
    expect(app.texts()).toContain("Claude Sonnet (2)");
    expect(app.texts()).toContain("GPT Mini");
    expect(app.texts()).toContain("custom-gateway/a-very-long-model-identifier-for-a-fine-tuned-checkpoint");
    expect(app.count("id:model-multi-select-no-chips-chip-0")).toBe(0);
  });

  test("a chip's remove button removes that index once", async () => {
    const app = await openUnit("model-multi-select");
    await app.press(`id:${CHIPS}-chip-1-remove`);
    expect(probeCount(app, `${CHIPS}:onRemove:1`)).toBe(1);
    expect(probeCount(app, `${CHIPS}:onRemove:0`)).toBe(0);
  });

  test("only models with variants get a variant picker, which shows Default or the chosen variant", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.shows(`id:${CHIPS}-variant-0`)).toBe(true);
    expect(app.shows(`id:${CHIPS}-variant-2`)).toBe(true);
    expect(app.count(`id:${CHIPS}-variant-3`)).toBe(0);
    expect(app.shows(`id:${CHIPS}-variant-0 >> text:${t("multirun.modelMultiSelect.variant.default")}`)).toBe(true);
    expect(app.shows(`id:${CHIPS}-variant-2 >> text:high`)).toBe(true);
  });

  test("choosing a variant updates that model, choosing Default clears it", async () => {
    const app = await openUnit("model-multi-select");
    await app.press(`id:${CHIPS}-variant-0`);
    await app.press("role:option[max]");
    expect(probeCount(app, `${CHIPS}:onUpdate:0:claude-sonnet:max`)).toBe(1);
    await app.press(`id:${CHIPS}-variant-2`);
    await app.press(`role:option[${t("multirun.modelMultiSelect.variant.default")}]`);
    expect(probeCount(app, `${CHIPS}:onUpdate:2:gpt-mini:default`)).toBe(1);
  });

  test("the add button opens the model list and closes it again, Escape closes it too", async () => {
    const app = await openUnit("model-multi-select");
    await app.press(`id:${CHIPS}-add`);
    expect(app.shows(`id:${CHIPS}-popup`)).toBe(true);
    expect(app.accessibility(`id:${CHIPS}-add`)?.expanded).toBe(true);
    await app.press(`id:${CHIPS}-add`);
    await app.waitUntil(() => !app.shows(`id:${CHIPS}-popup`));
    await app.press(`id:${CHIPS}-add`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(`id:${CHIPS}-popup`));
  });

  test("at the maximum the add button is disabled and opens nothing", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.accessibility("id:model-multi-select-full-add")?.disabled).toBe(true);
    await app.press("id:model-multi-select-full-add").catch(() => undefined);
    expect(app.count("id:model-multi-select-full-popup")).toBe(0);
  });

  test("a single-select picker stays enabled with its one model chosen", async () => {
    const app = await openUnit("model-multi-select");
    expect(app.accessibility("id:model-multi-select-single-add")?.disabled).toBe(false);
  });

  test("the add button's tooltip shows on hover", async () => {
    const app = await openUnit("model-multi-select");
    await app.hover("id:model-multi-select-tooltip-add");
    await app.waitUntil(() => app.shows("id:model-multi-select-tooltip-add-tooltip"));
    expect(app.texts()).toContain("Add a model to compare");
  });
});
