import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fixtureContent, fixturePluginEntry, fixturePluginFile, fixtureProjectEntry } from "../../src/ui/plugins-page.states";
import reactDark from "../../units/plugins-page/react.dark.layout.json";
import reactLight from "../../units/plugins-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:plugins-page-${part}`;
const state = (name: string) => `id:plugins-state-${name}`;

for (const [theme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches the React frame and editor in ${theme}`, async () => {
    const app = await openUnit("plugins-page", { colorScheme: theme });
    for (const name of ["frame", "options-field"]) {
      const node = reference.nodes.find((item: { testID: string | null }) => item.testID === `plugins-page-${name}`);
      expect(node).toBeDefined();
      expect(app.count(id(name))).toBe(1);
      expectReactBox({ id: node?.testID, height: app.layout(id(name))?.height }, { id: node?.testID, height: node?.bounds.height });
      expectReactBox({ id: `plugins-page-${name}`, fill: app.viewStyle(id(name))?.backgroundColor ?? null }, {
        id: `plugins-page-${name}`, fill: node?.background,
      });
    }
    expect(app.value(id("options-field"))).toBe(JSON.stringify(fixturePluginEntry.options, null, 2));
  });
}

test("the current draft is carried on blur, invalid JSON is visible, and selection replaces the draft", async () => {
  const app = await openUnit("plugins-page");
  const options = id("options-field");
  expect(app.accessibility(options)?.name).toBe("Options (JSON)");
  await app.drag(options, { x: 0, y: 0 }, { hold: 0 });
  await app.type(options, "oops");
  expect(app.value(options)).toContain("oops");
  expect(app.count(id("invalid"))).toBe(1);
  const draft = app.value(options);
  await app.press(id("delete"));
  expect((app.storage()[PROBE_KEY] ?? "").split(`entry:${fixturePluginEntry.id}:${fixturePluginEntry.spec}:${draft}`)).toHaveLength(2);
  await app.keyboard.press("escape");
  await app.press(state("project-entry"));
  expect(app.value(options)).toBe(JSON.stringify(fixtureProjectEntry.options, null, 2));
  expect(app.count(id("invalid"))).toBe(0);
});

test("load, stale and failure states cannot submit a file from the previous scope", async () => {
  const app = await openUnit("plugins-page");
  await app.press(state("file"));
  const content = id("content-field");
  expect(app.value(content)).toBe(fixtureContent);
  await app.type(content, "changed");
  const changed = app.value(content);
  await app.keyboard.press("mod+enter");
  expect(probeCount(app, `file:${fixturePluginFile.id}:${changed}`)).toBe(1);
  for (const branch of ["file-loading", "stale", "file-error"]) {
    await app.press(state(branch));
    expect(app.count(content)).toBe(0);
    expect(app.count(id(branch === "file-error" ? "read-error" : "loading"))).toBe(1);
  }
});

test("delete confirmation is dismissible until the original target is submitted", async () => {
  const app = await openUnit("plugins-page");
  await app.press(id("delete"));
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Delete plugin" });
  expect(app.count(`role:dialog >> ${id("confirm")}`)).toBe(1);
  await app.press(id("cancel"));
  expect(app.count(id("confirm"))).toBe(0);
  await app.press(id("delete"));
  await app.press(id("remove"));
  expect(probeCount(app, `delete:entry:${fixturePluginEntry.id}:${fixturePluginEntry.spec}`)).toBe(1);
  expect(app.accessibility(id("remove"))?.disabled).toBe(true);
  expect(app.accessibility(id("cancel"))?.disabled).toBe(true);
  await app.keyboard.press("escape");
  expect(app.count(id("confirm"))).toBe(1);
});

test("policy blocking is shown and the narrow RTL file keeps its editor", async () => {
  const app = await openUnit("plugins-page");
  await app.press(state("blocked"));
  expect(app.count(id("blocked"))).toBe(1);
  await app.press(state("rtl"));
  expect(app.layout(id("frame"))?.width).toBe(300);
  expect(app.value(id("content-field"))).toBe(fixtureContent);
});
