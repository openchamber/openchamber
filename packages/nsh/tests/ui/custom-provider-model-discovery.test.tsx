import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { formatGoalTokens } from "@/lib/sessionGoalMetadata";

import { t } from "../../src/lib/i18n";
import { customProviderModelDiscoveryStates } from "../../src/ui/custom-provider-model-discovery.states";
import reactDark from "../../units/custom-provider-model-discovery/react.dark.layout.json";
import reactLight from "../../units/custom-provider-model-discovery/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = customProviderModelDiscoveryStates.flatMap(({ id, models }) => [
  id,
  `${id}-title`,
  `${id}-counts`,
  `${id}-toggle-all`,
  `${id}-search`,
  `${id}-list`,
  `${id}-import`,
  `${id}-cancel`,
  `${id}-empty`,
  ...models.map((_model, index) => `${id}-model-${index}`),
]);

const counts = (matching: number, total: number, selected: number) =>
  t("settings.providers.page.custom.discovery.counts", { matching, total, selected });

describe("CustomProviderModelDiscovery", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("custom-provider-model-discovery", { colorScheme: scheme });
      let compared = 0;
      for (const id of partIds) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared++;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared > 0).toBe(true);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("every new model starts selected; one already added stays checked and disabled", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.texts()).toContain(counts(3, 3, 2));
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.alreadyAdded"));
    expect(app.accessibility("id:discovery-few-model-1")?.disabled).toBe(true);
  });

  test("a row toggles its model, and Add sends the selected models once", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await app.press("id:discovery-few-model-0");
    expect(app.texts()).toContain(counts(3, 3, 1));
    await app.press("id:discovery-few-import");
    expect(probeCount(app, "discovery-few:add:mistral-small-latest")).toBe(1);
  });

  test("select all and deselect all follow what is visible", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.deselectAll"));
    await app.press("id:discovery-few-toggle-all");
    expect(app.texts()).toContain(counts(3, 3, 0));
    expect(app.accessibility("id:discovery-few-import")?.disabled).toBe(true);
    await app.press("id:discovery-few-toggle-all");
    expect(app.texts()).toContain(counts(3, 3, 2));
  });

  test("with every model added there is nothing to select or add", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.accessibility("id:discovery-all-added-toggle-all")?.disabled).toBe(true);
    expect(app.accessibility("id:discovery-all-added-import")?.disabled).toBe(true);
  });

  test("a long list has a search that filters by id, and a query without matches says so", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.shows("id:discovery-few-search")).toBe(false);
    await app.type("id:discovery-many-search", "07");
    expect(app.texts()).toContain(counts(1, 12, 12));
    await app.clear("id:discovery-many-search");
    await app.type("id:discovery-many-search", "zzz");
    await app.waitFor("id:discovery-many-empty");
    expect(app.texts()).toContain(t("settings.agents.modelSelector.state.noModelsFound"));
  });

  test("Cancel runs once", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await app.press("id:discovery-few-cancel");
    expect(probeCount(app, "discovery-few:cancel")).toBe(1);
  });

  test("Add with the initial selection sends every new model in list order", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.importSelected", { count: 2 }));
    await app.press("id:discovery-few-import");
    expect(probeCount(app, "discovery-few:add:llama-3.3-70b-instruct,mistral-small-latest")).toBe(1);
  });

  test("a row shows its context and output limits, the metadata ones when the model has none of its own", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    const limits = (context: number | null, output: number | null) => [
      context ? t("settings.providers.page.custom.discovery.contextValue", { value: formatGoalTokens(context) }) : null,
      output ? t("settings.providers.page.custom.discovery.outputValue", { value: formatGoalTokens(output) }) : null,
    ].filter(Boolean).join(" · ");
    const texts = app.texts();
    expect(texts).toContain(limits(131072, 8192));
    expect(texts).toContain(limits(32768, null));
    expect(texts).toContain(limits(204800, 131072));
    expect(texts).toContain(limits(262144, 32768));
  });

  test("with no models the list says so and nothing can be selected or added", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.texts()).toContain(counts(0, 0, 0));
    expect(app.shows("id:discovery-empty-empty")).toBe(true);
    expect(app.accessibility("id:discovery-empty-toggle-all")?.disabled).toBe(true);
    expect(app.accessibility("id:discovery-empty-import")?.disabled).toBe(true);
    expect(app.shows("id:discovery-empty-search")).toBe(false);
  });

  test("the search matches the metadata name too, and Escape clears a query", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await app.type("id:discovery-many-search", "lunar");
    expect(app.texts()).toContain(counts(1, 12, 12));
    expect(app.texts()).toContain("model-12");
    await app.keyboard.press("escape");
    expect(app.value("id:discovery-many-search")).toBe("");
    expect(app.texts()).toContain(counts(12, 12, 12));
  });

  test("deselect all only touches the visible models", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await app.type("id:discovery-many-search", "07");
    await app.press("id:discovery-many-toggle-all");
    expect(app.texts()).toContain(counts(1, 12, 11));
    expect(app.texts()).toContain(t("settings.providers.page.custom.discovery.selectAll"));
  });

  test("a focused row toggles with Space and Return", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await app.press("id:discovery-few-model-0");
    expect(app.texts()).toContain(counts(3, 3, 1));
    await app.keyboard.press("space");
    expect(app.texts()).toContain(counts(3, 3, 2));
    await app.keyboard.press("return");
    expect(app.texts()).toContain(counts(3, 3, 1));
  });

  test("an added model's row does not toggle", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    await expect(app.press("id:discovery-few-model-1")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.texts()).toContain(counts(3, 3, 2));
  });

  test("the buttons are named by their texts", async () => {
    const app = await openUnit("custom-provider-model-discovery");
    expect(app.accessibility("id:discovery-few-import")?.role).toBe("button");
    expect(app.accessibility("id:discovery-few-import")?.name).toBe(t("settings.providers.page.custom.discovery.importSelected", { count: 2 }));
    expect(app.accessibility("id:discovery-few-cancel")?.name).toBe(t("settings.providers.page.custom.discovery.cancel"));
    expect(app.accessibility("id:discovery-many-search >> label:Search models")?.name).toBe(t("settings.agents.modelSelector.searchPlaceholder"));
  });
});
