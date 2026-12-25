import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { keyProviderFieldStates } from "../../src/ui/key-provider-field.states";
import reactDark from "../../units/key-provider-field/react.dark.layout.json";
import reactLight from "../../units/key-provider-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = keyProviderFieldStates.flatMap(({ id }) => [id, `${id}-status`, `${id}-select`]);

describe("KeyProviderField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("key-provider-field", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("key-provider-field");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a failed provider list says so and offers Retry once per press", async () => {
    const app = await openUnit("key-provider-field");
    expect(app.texts()).toContain("The OpenCode providers could not be read.");
    await app.press("id:key-provider-field-compatible-status >> text:Retry");
    expect(probeCount(app, "key-provider-field-compatible:refresh")).toBe(1);
  });

  test("a typed key replaces the provider key: the choice is disabled and says why, with no Retry", async () => {
    const app = await openUnit("key-provider-field");
    expect(app.texts()).toContain("The key typed above is used instead.");
    expect(app.enabled("id:key-provider-field-stt-select")).toBe(false);
    expect(app.count("id:key-provider-field-stt-status >> text:Retry")).toBe(0);
  });
});
