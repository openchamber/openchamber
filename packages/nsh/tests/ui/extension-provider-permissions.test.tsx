import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { extensionProviderPermissionsStates } from "../../src/ui/extension-provider-permissions.states";
import reactDark from "../../units/extension-provider-permissions/react.dark.layout.json";
import reactLight from "../../units/extension-provider-permissions/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "extension-provider-permissions";
const quota = "Rapporte la consommation comme un fournisseur intégré, avec les identifiants qu'OpenCode conserve pour anthropic, openai.";
const quotaWithoutProviders = "Rapporte la consommation comme un fournisseur intégré ; elle ne reçoit aucun identifiant d'OpenCode.";
const quotaWithLongList = "Rapporte la consommation comme un fournisseur intégré, avec les identifiants qu'OpenCode conserve pour anthropic, openai, google, openrouter, github-copilot, amazon-bedrock, mistral.";
const opencode = "Lit les sessions, les messages, les projets et les événements en direct de l'OpenCode utilisé par cette application. Lecture seule.";
const accounts = "Changer de compte fournisseur";
const accountsDetail = "Liste vos comptes enregistrés chez tous les fournisseurs de modèles connectés et peut changer le compte utilisé par OpenChamber. Aucune clé ni aucun jeton ne sont partagés.";

const expected = {
  empty: {},
  "quota-no-providers": { quota: quotaWithoutProviders },
  "opencode-requested": { opencode },
  "accounts-requested": {},
  "granted-only": {},
  "accounts-granted": { accounts, "accounts-detail": accountsDetail },
  all: { quota, opencode, accounts, "accounts-detail": accountsDetail },
  narrow: { quota: quotaWithLongList },
  rtl: { quota, opencode, accounts, "accounts-detail": accountsDetail },
};

const paragraphs = ["quota", "opencode", "accounts", "accounts-detail"];

describe("ExtensionProviderPermissions", () => {
  test("explains quota and the requested OpenCode capability, and shows provider accounts only with both request and grant", async () => {
    const app = await openUnit(unit);
    for (const [state, entries] of Object.entries<Record<string, string>>(expected)) {
      for (const part of paragraphs) {
        const selector = `id:${unit}-${state}-${part}`;
        const text = entries[part];
        expect(app.count(selector)).toBe(text === undefined ? 0 : 1);
        if (text !== undefined) expect(app.accessibility(selector)?.name).toBe(text);
      }
    }
    expect(app.count("role:button")).toBe(0);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state matches React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of extensionProviderPermissionsStates) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(frame).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: frame?.bounds.height, fill: frame?.background,
        });
      }
      const referenceTexts = react.nodes
        .filter((node: { text: string | null }) => node.text)
        .map((node: { text: string }) => node.text);
      expect(referenceTexts.length).toBeGreaterThan(0);
      expect(app.texts()).toEqual(referenceTexts);
    });
  }
});
