import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { pluginsGridStates, pluginsID } from "../../src/ui/plugins-grid.states";
import reactDark from "../../units/plugins-grid/react.dark.layout.json";
import reactLight from "../../units/plugins-grid/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("plugins-grid", {}, { only });
const row = (mode: string, id: string) => `id:${pluginsID(mode)}-${id}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`plugin frames have the React height and fill in ${colorScheme}`, async () => {
    const app = await openUnit("plugins-grid", { colorScheme, height: 6500 });
    for (const { id } of pluginsGridStates) {
      const testID = `${pluginsID(id)}-frame`;
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === testID);
      expect({ testID, found: !!node }).toEqual({ testID, found: true });
      expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: node?.bounds.height });
      expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
        id: testID, fill: node?.background ?? null,
      });
    }
    expect(reference.nodes.some((node: { text?: string }) => node.text === "memory")).toBe(true);
    expect(app.texts()).toContain("memory");
  });
}

test("a declaration opens its options whether the runtime is ready or unavailable", async () => {
  for (const state of ["base", "error"]) {
    const app = await open(state);
    expect(app.count(row(state, "memory-package"))).toBe(0);
    await app.press(row(state, "memory-config-card"));
    expect(probeCount(app, `${pluginsID(state)}:select:memory-config:{"owner":"user"}`)).toBe(1);
    const banner = app.texts().filter((text) => text === t("settings.plugins.status.sidebar.unavailable"));
    expect(banner).toHaveLength(state === "error" ? 1 : 0);
  }
});

test("same-name and nested targets keep independent cards and select their own data", async () => {
  const state = "separate-declarations";
  const app = await open(state);
  for (const id of ["user", "project", "different", "nested", "alias"]) expect(app.count(row(state, id))).toBe(1);
  await app.press(row(state, "user-card"));
  await app.press(row(state, "project-card"));
  expect(probeCount(app, `${pluginsID(state)}:select:user:{"owner":"user"}`)).toBe(1);
  expect(probeCount(app, `${pluginsID(state)}:select:project:{"owner":"project"}`)).toBe(1);
});

test("separate registry results flag only the missing declaration", async () => {
  const app = await open("separate-registry");
  expect(app.count(row("separate-registry", "project"))).toBe(1);
  expect(app.count(row("separate-registry", "user"))).toBe(1);
  expect(app.texts().filter((text) => text === t("settings.plugins.registry.banner.invalid.title"))).toHaveLength(1);
});

test("linked and real package cards are separate and a declared file keeps its editor", async () => {
  const linked = await open("linked");
  expect(linked.count(row("linked", "real"))).toBe(1);
  expect(linked.count(row("linked", "alias"))).toBe(1);
  const file = await open("declared-file");
  expect(file.count(row("declared-file", "file-config"))).toBe(1);
  await file.press(row("declared-file", "memory-file-card"));
  expect(probeCount(file, 'plugins-grid-declared-file:select:memory-file:null')).toBe(1);
  await file.rightClick(row("declared-file", "memory-file"));
  await file.press(`role:menuitem[${t("settings.common.actions.delete")}]`);
  expect(probeCount(file, 'plugins-grid-declared-file:delete:{"kind":"file","id":"memory-file","label":"memory.ts"}')).toBe(1);
});

test("toggle state follows settings, locks unavailable switches and keeps pending requests separate", async () => {
  const base = await open("base");
  expect(base.accessibility(row("base", "memory-config-switch"))).toMatchObject({ role: "switch", checked: "true", disabled: false });
  expect(base.accessibility(row("base", "disabled-switch"))).toMatchObject({ checked: "false", disabled: false });
  expect(base.accessibility(row("base", "unavailable-switch"))).toMatchObject({ checked: "true", disabled: true });
  const app = await open("parallel");
  const first = row("parallel", "first-switch");
  const second = row("parallel", "second-switch");
  await app.press(first);
  await app.press(second);
  expect(probeCount(app, "plugins-grid-parallel:toggle:first:false")).toBe(1);
  expect(probeCount(app, "plugins-grid-parallel:toggle:second:false")).toBe(1);
  expect(app.accessibility(first)?.disabled).toBe(true);
  expect(app.accessibility(second)?.disabled).toBe(true);
  await app.press("id:finish-first");
  expect(app.accessibility(first)?.disabled).toBe(false);
  expect(app.accessibility(second)?.disabled).toBe(true);
  await app.press("id:finish-second");
  expect(app.accessibility(second)?.disabled).toBe(false);
});

test("an overriding allow has a disabled but checked switch, with the reason on hover or tap", async () => {
  const app = await open("allow");
  for (const id of ["stored-off", "server-said"]) {
    expect(app.accessibility(row("allow", `${id}-switch`))).toMatchObject({ checked: "true", disabled: true });
  }
  const reason = t("settings.plugins.switch.overriddenByConfig");
  expect(app.texts()).not.toContain(reason);
  await app.hover(row("allow", "stored-off-hint-trigger"));
  await app.waitUntil(() => app.texts().includes(reason));
  const phone = await openUnit("plugins-grid", { platform: "ios" }, { only: "allow" });
  expect(phone.texts()).not.toContain(reason);
  await phone.press(row("allow", "stored-off-hint-trigger"));
  await phone.waitUntil(() => phone.texts().includes(reason));
});

test("only real policy rules block switches, and the policy refresh settles the old denial", async () => {
  const app = await open("deny");
  for (const id of ["file-layer", "env-layer"]) expect(app.accessibility(row("deny", `${id}-switch`))).toMatchObject({ checked: "true", disabled: false });
  for (const id of ["users-rule", "users-wildcard"]) expect(app.accessibility(row("deny", `${id}-switch`))).toMatchObject({ checked: "false", disabled: true });
  await app.press("id:clear-policy");
  for (const id of ["users-rule", "users-wildcard"]) expect(app.accessibility(row("deny", `${id}-switch`))).toMatchObject({ checked: "true", disabled: false });
});

test("refresh dispatches both reads and disables its button while a read is active", async () => {
  const active = await open("base");
  await active.press(row("base", "refresh"));
  expect(probeCount(active, "plugins-grid-base:refresh")).toBe(1);
  expect(probeCount(active, "plugins-grid-base:check")).toBe(1);
  const loading = await open("loading");
  expect(loading.accessibility(row("loading", "refresh"))).toMatchObject({ role: "button", name: t("settings.plugins.sidebar.actions.refresh"), disabled: true });
});

test("typing into search hides the add card and explains an empty result", async () => {
  const app = await open("base");
  await app.type(row("base", "search"), "not a plugin");
  expect(app.count(row("base", "add"))).toBe(0);
  expect(app.texts()).toContain(t("settings.plugins.grid.noMatches", { query: "not a plugin" }));
});
