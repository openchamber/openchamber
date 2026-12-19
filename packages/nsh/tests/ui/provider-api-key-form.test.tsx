import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { providerApiKeyFormStates } from "../../src/ui/provider-api-key-form.states";
import reactDark from "../../units/provider-api-key-form/react.dark.layout.json";
import reactLight from "../../units/provider-api-key-form/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "provider-api-key-form";
const FIELDS = "provider-api-key-form-fields";
const BARE = "provider-api-key-form-bare";

describe("ProviderApiKeyForm", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every form, key row and button is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const id of providerApiKeyFormStates.flatMap((state) => [state.id, `${state.id}-row`, `${state.id}-key`, `${state.id}-save`])) {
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
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the key field is named and Save key is a button", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("label:API key")).toBeGreaterThan(0);
    expect(app.accessibility(`id:${BARE}-save`)?.role).toBe("button");
    expect(app.texts()).toContain("Save key");
  });

  test("an empty key sends nothing", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${BARE}-save`);
    expect(probeCount(app, `${BARE}:onSaved`)).toBe(0);
  });

  test("a key method without a form sends the trimmed bare key once and reports it saved", async () => {
    const app = await openUnit(UNIT);
    await app.type(`id:${BARE}-key`, " sk-test ");
    await app.press(`id:${BARE}-save`);
    await app.waitUntil(() => probeCount(app, `${BARE}:onSaved`) === 1);
    expect(probeCount(app, `${BARE}:connectKey:${JSON.stringify({ integrationID: "cloudflare-ai-gateway", key: "sk-test" })}`)).toBe(1);
  });

  test("a blank required field stops the save and names the field", async () => {
    const app = await openUnit(UNIT);
    await app.type(`id:${FIELDS}-key`, "cfut_TEST");
    await app.press(`id:${FIELDS}-save`);
    expect(app.texts()).toContain("Fill in “Enter your Cloudflare Account ID” to continue");
    expect(probeCount(app, `${FIELDS}:onSaved`)).toBe(0);
  });

  test("a refused key keeps the form and does not report it saved", async () => {
    const app = await openUnit(UNIT, {}, { failSave: "true" });
    await app.type(`id:${BARE}-key`, "sk-test");
    await app.press(`id:${BARE}-save`);
    await app.waitUntil(() => probeCount(app, `${BARE}:connectKey:${JSON.stringify({ integrationID: "cloudflare-ai-gateway", key: "sk-test" })}`) === 1);
    expect(probeCount(app, `${BARE}:onSaved`)).toBe(0);
  });
});
