import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { integrationsPageStates } from "../../src/ui/integrations-page.states";
import type { IntegrationsPageState } from "../../src/ui/integrations-page.states";
import reactDark from "../../units/integrations-page/react.dark.layout.json";
import reactLight from "../../units/integrations-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const browse = "id:integrations-page-browse";
const builtIn = "id:integrations-page-first-party";
const catalog = "id:integrations-page-catalog";

async function state(app: App, id: IntegrationsPageState["id"]) {
  await app.press(`id:integrations-state-${id}`);
  await app.waitFor(`id:integrations-state-selected-${id}`);
}

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the desktop page, catalog section and browse action match React in ${scheme}`, async () => {
    const app = await openUnit("integrations-page", { colorScheme: scheme });
    for (const id of ["integrations-state-selected-desktop", "integrations-page", "integrations-page-browse", "integrations-page-catalog"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(expected).toBeDefined();
      expect(app.count(`id:${id}`)).toBe(1);
      expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
    }
    expect(app.texts()).toContain("Browse integrations");
    expect(app.texts()).toContain("OpenChamber extensions");
    expect(app.count(builtIn)).toBe(0);
  });
}

test("Browse integrations opens the catalog and closes settings exactly once", async () => {
  const app = await openUnit("integrations-page");
  expect(app.accessibility(browse)).toMatchObject({ role: "button", name: "Browse integrations", disabled: false });
  await app.press(browse);
  await app.waitFor("id:integrations-catalog-open");
  expect(app.texts()).toContain("Catalog open, Settings closed");
  expect(probeCount(app, "browse")).toBe(1);
  expect(app.count(browse)).toBe(0);
});

test("keyboard activation on Browse performs the same navigation", async () => {
  const app = await openUnit("integrations-page");
  await state(app, "narrow-rtl");
  const pressed = integrationsPageStates.findIndex(({ id }) => id === "narrow-rtl");
  for (const _ of integrationsPageStates.slice(pressed)) await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.count("id:integrations-catalog-open")).toBe(1);
  expect(probeCount(app, "browse")).toBe(1);
});

test("the first-party section shows each served kind in order and excludes disabled guests", async () => {
  const app = await openUnit("integrations-page");
  await state(app, "populated");
  expect(app.texts()).toContain("Built-in integrations");
  expect(app.texts()).toContain("Fixture Forge");
  expect(app.texts()).toContain("Fixture Tracker");
  expect(app.texts()).toContain("Built-in connector");
  expect(app.texts()).not.toContain("Disabled connector");
  const source = app.layout("id:integrations-page-source-fixture-forge");
  const tracker = app.layout("id:integrations-page-tracker-fixture-tracker");
  const guest = app.layout("id:integrations-page-guest-fixture-built-in");
  expect(source).not.toBeNull();
  expect(tracker).not.toBeNull();
  expect(guest).not.toBeNull();
  expect(source?.y).toBeLessThan(tracker?.y ?? 0);
  expect(tracker?.y).toBeLessThan(guest?.y ?? 0);
});

test("a tracker only belongs to built-ins when its API is served and it is not an extension", async () => {
  const app = await openUnit("integrations-page");
  await state(app, "tracker-only");
  expect(app.count(builtIn)).toBe(1);
  expect(app.count("id:integrations-page-tracker-fixture-tracker")).toBe(1);
  await state(app, "trackers-unavailable");
  expect(app.count(builtIn)).toBe(0);
  await state(app, "extension-tracker");
  expect(app.count(builtIn)).toBe(0);
  expect(app.count("id:integrations-page-tracker-ext-fixture-integration")).toBe(0);
});

test("enterprise, VS Code and mobile omit the browse action while retaining their own available sections", async () => {
  const app = await openUnit("integrations-page");
  await state(app, "enterprise");
  expect(app.count(browse)).toBe(0);
  expect(app.count(catalog)).toBe(1);
  for (const id of ["vscode", "mobile"] as const) {
    await state(app, id);
    expect(app.count(browse)).toBe(0);
    expect(app.count(builtIn)).toBe(0);
    expect(app.count(catalog)).toBe(0);
  }
  expect(probeCount(app, "browse")).toBe(0);
});

test("a narrow RTL desktop pane still offers Browse and shows its local connector", async () => {
  const app = await openUnit("integrations-page");
  await state(app, "narrow-rtl");
  expect(app.layout("id:integrations-state-selected-narrow-rtl")?.width).toBe(320);
  expect(app.texts()).toContain("חיבור לצוות עם כותרת ארוכה לתצוגה צרה");
  expect(app.accessibility(browse)?.name).toBe("Browse integrations");
  expect(app.count(builtIn)).toBe(0);
});
