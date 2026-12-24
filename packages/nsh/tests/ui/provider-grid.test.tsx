import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { gridStates } from "../../src/ui/provider-grid.states";
import reactDark from "../../units/provider-grid/react.dark.layout.json";
import reactLight from "../../units/provider-grid/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const CATALOG = "provider-grid-catalog";
const open = (only: string) => openUnit("provider-grid", { height: 800 }, { only });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`provider page frames have the React heights and fills in ${colorScheme}`, async () => {
    const app = await openUnit("provider-grid", { colorScheme, height: 4000 });
    for (const { id } of gridStates) {
      const testID = `${id}-frame`;
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
      expect({ testID, found: !!node }).toEqual({ testID, found: true });
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: node?.background ?? null,
      });
    }
    expectReactTexts(app, reference.nodes, ["Providers"]);
  });
}

test("search filters cards and hides connect, then explains when nothing matches", async () => {
  const app = await open(CATALOG);
  const search = `id:${CATALOG}-search`;
  expect(app.count(`${search} >> label:${t("settings.providers.grid.searchPlaceholder")}`)).toBe(1);
  await app.type(search, "OpenAI");
  expect(app.count(`id:${CATALOG}-provider-openai`)).toBe(1);
  expect(app.count(`id:${CATALOG}-provider-opencode`)).toBe(1);
  expect(app.count(`id:${CATALOG}-provider-anthropic`)).toBe(0);
  expect(app.count(`id:${CATALOG}-connect`)).toBe(0);
  await app.type(search, " nonexistent");
  expect(app.texts()).toContain(t("settings.providers.grid.noMatches", { query: "OpenAI nonexistent" }));
});

test("the search field keeps the focus while the cards are filtered", async () => {
  const app = await open(CATALOG);
  const search = `id:${CATALOG}-search >> label:${t("settings.providers.grid.searchPlaceholder")}`;
  await app.type(search, "g");
  for (const key of ["o", "o"]) await app.keyboard.press(key);
  expect(app.value(search)).toBe("goo");
  expect(app.count(`id:${CATALOG}-provider-google`)).toBe(1);
  expect(app.count(`id:${CATALOG}-provider-anthropic`)).toBe(0);
});

test("pills report account count, expired login, project scope and models", async () => {
  const app = await open(CATALOG);
  const texts = app.texts();
  expect(texts).toContain(t("settings.providers.card.status.accounts", { count: 2 }));
  for (const status of ["connected", "reauthNeeded", "environment", "noModels", "signInNeeded"] as const) {
    expect(texts).toContain(t(`settings.providers.card.status.${status}`));
  }
  expect(texts).toContain(t("settings.providers.card.source.project"));
  expect(texts).toContain(t("settings.providers.card.billing.payPerUse"));
  expect(texts).toContain(t("settings.providers.card.billing.subscription"));
});

test("provider and connect cards dispatch the corresponding selection", async () => {
  const app = await open(CATALOG);
  await app.press(`id:${CATALOG}-connect`);
  await app.press(`id:${CATALOG}-provider-opencode`);
  expect(probeCount(app, `${CATALOG}:connect`)).toBe(1);
  expect(probeCount(app, `${CATALOG}:select:opencode`)).toBe(1);
});

test("policy removes Connect and shows the blocked provider and its rule", async () => {
  const app = await open(CATALOG);
  await app.press("id:provider-grid-mode-enterprise");
  expect(app.count(`id:${CATALOG}-connect`)).toBe(0);
  expect(app.texts()).toContain(t("settings.providers.enterpriseManagedBy", { organization: "Example Org" }));
  expect(app.texts()).toContain('provider.use "blocked" → deny');
  expect(app.texts()).toContain(t("settings.providers.blocked.sourceUnavailable"));
  await app.press("id:provider-grid-mode-policy-unreadable");
  expect(app.texts()).toContain(t("settings.providers.enterprisePolicyUnreadable"));
  await app.press("id:provider-grid-mode-policy-missing");
  expect(app.texts()).toContain(t("settings.providers.enterprisePolicyMissing"));
});

test("enabling identifies the provider, while a locked enable cannot dispatch", async () => {
  const enabled = await open("provider-grid-disabled");
  await enabled.press("id:provider-grid-disabled-disabled-fixture-disabled-enable");
  expect(probeCount(enabled, "provider-grid-disabled:enable:fixture-disabled")).toBe(1);
  expect(enabled.count("id:provider-grid-disabled-disabled-fixture-disabled")).toBe(0);
  const locked = await open("provider-grid-disabled-locked");
  const button = "id:provider-grid-disabled-locked-disabled-fixture-disabled-enable";
  expect(locked.accessibility(button)).toMatchObject({ role: "button", name: t("settings.providers.disabled.enable"), disabled: true });
  await expect(locked.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(probeCount(locked, "provider-grid-disabled-locked:enable:fixture-disabled")).toBe(0);
});

test("classification card reflects setup state and opens classification settings", async () => {
  const app = await open(CATALOG);
  for (const [mode, key] of [["ready", "ready"], ["off", "off"], ["not-set-up", "notSetUp"]] as const) {
    await app.press(`id:provider-grid-mode-classifier-${mode}`);
    expect(app.texts()).toContain(t(`settings.classification.card.${key}`));
  }
  await app.press(`id:${CATALOG}-classification`);
  expect(probeCount(app, `${CATALOG}:classification`)).toBe(1);
});
