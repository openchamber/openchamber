import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { providerFormFieldsStates } from "../../src/ui/provider-form-fields.states";
import reactDark from "../../units/provider-form-fields/react.dark.layout.json";
import reactLight from "../../units/provider-form-fields/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...providerFormFieldsStates];
const SELECT = "provider-form-fields-select";

describe("ProviderFormFields", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("provider-form-fields", { colorScheme: scheme });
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
    const app = await openUnit("provider-form-fields");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a field is labelled by its title, or its key without one, with its description", async () => {
    const app = await openUnit("provider-form-fields");
    expect(app.accessibility("id:provider-form-fields-text-apiKey-label")?.name).toBe("API key");
    expect(app.accessibility("id:provider-form-fields-text-baseUrl-label")?.name).toBe("baseUrl");
    expect(app.shows(`id:${SELECT}-region-description`)).toBe(true);
    expect(app.count("id:provider-form-fields-text-apiKey-description")).toBe(0);
  });

  test("an option list shows the chosen label, its options with descriptions, and Other when typing is allowed", async () => {
    const app = await openUnit("provider-form-fields");
    expect(app.shows(`id:${SELECT}-region-select >> text:US East`)).toBe(true);
    expect(app.accessibility(`id:${SELECT}-region-select`)?.label).toBe("Region");
    await app.press(`id:${SELECT}-region-select`);
    expect(app.texts()).toContain("US East · Virginia");
    expect(app.texts()).toContain("EU West");
    expect(app.texts()).toContain(t("settings.providers.page.auth.field.other"));
  });

  test("choosing an option reports it once; choosing Other clears the value and shows a text field", async () => {
    const app = await openUnit("provider-form-fields");
    await app.press(`id:${SELECT}-region-select`);
    await app.press("role:option[EU West]");
    expect(probeCount(app, `${SELECT}:change:region:eu-west-1`)).toBe(1);
    await app.press(`id:${SELECT}-region-select`);
    await app.press(`role:option[${t("settings.providers.page.auth.field.other")}]`);
    expect(probeCount(app, `${SELECT}:change:region:`)).toBe(1);
    expect(app.shows(`id:${SELECT}-region-other`)).toBe(true);
    await app.type(`id:${SELECT}-region-other`, "ap");
    expect(probeCount(app, `${SELECT}:change:region:ap`)).toBe(1);
    await app.press(`id:${SELECT}-region-select`);
    await app.press("role:option[US East · Virginia]");
    expect(app.count(`id:${SELECT}-region-other`)).toBe(0);
  });

  test("a text field shows its value and placeholder and reports what is typed", async () => {
    const app = await openUnit("provider-form-fields");
    expect(app.value("id:provider-form-fields-filled-apiKey-input")).toBe("sk-live-123");
    await app.type("id:provider-form-fields-text-apiKey-input", "k");
    expect(probeCount(app, "provider-form-fields-text:change:apiKey:k")).toBe(1);
  });

  test("a number field starts empty, as React shows only string values", async () => {
    const app = await openUnit("provider-form-fields");
    expect(app.value("id:provider-form-fields-number-timeout-input")).toBe("");
  });

  test("a boolean field is a checkbox named by its label that reports its new state", async () => {
    const app = await openUnit("provider-form-fields");
    const box = "id:provider-form-fields-boolean-streaming-checkbox";
    expect(app.accessibility(box)?.label).toBe("Stream responses");
    expect(app.accessibility(box)?.checked).toBe("true");
    await app.press(box);
    expect(probeCount(app, "provider-form-fields-boolean:change:streaming:false")).toBe(1);
  });

  test("an external field opens its URL once", async () => {
    const app = await openUnit("provider-form-fields");
    expect(app.texts()).toContain(t("settings.providers.page.actions.open"));
    await app.press("id:provider-form-fields-external-console-open");
    expect(probeCount(app, "provider-form-fields-external:open:https://console.example.com/keys")).toBe(1);
  });
});
