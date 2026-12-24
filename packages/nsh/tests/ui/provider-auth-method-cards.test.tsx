import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/provider-auth-method-cards/react.dark.layout.json";
import reactLight from "../../units/provider-auth-method-cards/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const P = "provider-auth-method-cards";

describe("ProviderAuthMethodCards", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each method card has React's name and status", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain(t("settings.providers.page.auth.apiKeyLabel"));
    expect(texts).toContain("Claude Pro or Max");
    expect(texts).toContain("GitHub CLI");
    for (const key of [
      "settings.providers.methods.status.notConnected",
      "settings.providers.methods.status.inUse",
      "settings.providers.methods.status.notInUse",
      "settings.providers.card.status.reauthNeeded",
    ] as const) {
      expect(texts).toContain(t(key));
    }
  });

  test("without adding, only methods with credentials show", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-read-only-key`)).toBe(1);
    expect(app.count(`id:${P}-read-only-oauth`)).toBe(0);
    expect(app.count(`id:${P}-external-key`)).toBe(0);
  });

  test("a provider with accounts offers to add another instead of the form", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-accounts-oauth-trigger`);
    await app.waitFor(`id:${P}-accounts-oauth-add`);
    expect(app.accessibility(`id:${P}-accounts-oauth-add`)?.name).toBe(t("settings.providers.accounts.add"));
  });
});
