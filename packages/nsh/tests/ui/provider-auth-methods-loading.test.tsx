import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode } from "nsh/test";

import { providerAuthMethodsLoadingStates } from "../../src/ui/provider-auth-methods-loading.states";
import reactDark from "../../units/provider-auth-methods-loading/react.dark.layout.json";
import reactLight from "../../units/provider-auth-methods-loading/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "provider-auth-methods-loading";
const loadingText = "Chargement des méthodes d'authentification...";

function exposesAuthControl(node: AccessibilityNode | null): boolean {
  return node !== null && (
    node.role === "button" || node.label === "Clé API" || node.children.some(exposesAuthControl)
  );
}

describe("ProviderAuthMethodsLoading", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height, fill, and translated text in every state, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id } of providerAuthMethodsLoadingStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expect(expected.text).toBe(loadingText);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(app.texts()).toEqual(providerAuthMethodsLoadingStates.map(() => loadingText));
    });
  }

  test("reserves the open API key form's height without exposing its controls", async () => {
    const app = await openUnit(unit, {}, { compareLoaded: "true" });
    const loading = `id:${unit}-can-add`;
    const locked = `id:${unit}-locked`;
    const loaded = `id:${unit}-loaded-comparison`;
    await app.waitFor(loaded);

    const loadedHeight = app.layout(loaded)?.height ?? 0;
    expect(loadedHeight).toBeGreaterThan(30);
    expect(app.layout(loading)?.height).toBe(loadedHeight);
    expect(app.layout(locked)?.height).toBe(30);

    const keyField = "label:Clé API";
    const saveButton = "role:button[Enregistrer la clé]";
    expect(app.count(`${loaded} >> ${keyField}`)).toBe(1);
    expect(app.value(`${loaded} >> ${keyField}`)).toBe("");
    expect(app.count(`${loaded} >> ${saveButton}`)).toBe(1);
    expect(exposesAuthControl(app.accessibility(loaded))).toBe(true);
    for (const { id } of providerAuthMethodsLoadingStates) {
      expect(app.count(`id:${id} >> ${keyField}`)).toBe(0);
      expect(exposesAuthControl(app.accessibility(`id:${id}`))).toBe(false);
    }
  });
});
