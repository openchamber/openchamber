import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/mobile-workspace-drawer/react.dark.layout.json";
import reactLight from "../../units/mobile-workspace-drawer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:mobile-workspace-${part}`;
const state = (name: string) => `id:workspace-state-${name}`;

for (const [theme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`workspace panel and header match React in ${theme}`, async () => {
    const app = await openUnit("mobile-workspace-drawer", { colorScheme: theme });
    for (const name of ["panel", "header"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === `mobile-workspace-${name}`);
      expect(expected).toBeDefined();
      expect(app.count(id(name))).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(id(name))?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: `mobile-workspace-${name}`, fill: app.viewStyle(id(name))?.backgroundColor ?? null }, {
        id: `mobile-workspace-${name}`, fill: expected?.background,
      });
    }
  });
}

test("the header pill track keeps the phone geometry: 8px insets, 38px tabs in a 36px track", async () => {
  const app = await openUnit("mobile-workspace-drawer", { platform: "ios", width: 390, height: 844 });
  const track = app.layout(id("tabs-list"));
  const files = app.layout(id("tabs-files"));
  expect(track).not.toBe(null);
  expect(files).not.toBe(null);
  expect(track?.height).toBe(36);
  expect(files?.width).toBe(36);
  expect(files?.height).toBe(38);
  expect(files?.y).toBe((track?.y ?? 0) - 1);
});

test("work status supplies its sections action, and a single remaining tab uses a heading", async () => {
  const app = await openUnit("mobile-workspace-drawer");
  expect(app.accessibility(id("sections"))).toMatchObject({ role: "button", name: "Choose sections" });
  await app.press(state("single"));
  expect(app.count(id("tabs"))).toBe(0);
  expect(app.count(id("single-tab"))).toBe(1);
  expect(app.texts()).toContain("Work status");
  expect(app.accessibility(id("close"))).toMatchObject({ role: "button", name: "Close" });
});

test("selecting a tab passes its exact ID and Escape leaves the terminal alone", async () => {
  const app = await openUnit("mobile-workspace-drawer");
  await app.press(id("tabs-files"));
  expect(probeCount(app, "tab:files")).toBe(1);
  expect(app.count(id("sections"))).toBe(0);
  await app.press(id("tabs-terminal"));
  expect(probeCount(app, "tab:terminal")).toBe(1);
  await app.keyboard.press("escape");
  expect(probeCount(app, "close")).toBe(0);
  await app.press(id("close"));
  expect(probeCount(app, "close")).toBe(1);
});

test("the Browser tab stays blank even when the frame isolation probe succeeds", async () => {
  const app = await openUnit("mobile-workspace-drawer");
  await app.press(id("tabs-preview"));
  expect(probeCount(app, "tab:preview")).toBe(1);
  expect(app.count("id:mobile-browser")).toBe(0);
  expect(probeCount(app, "preview-back-bound")).toBe(0);
  expect(app.openedUrls()).toEqual([]);
});

test("the drawer closes with Escape, pages announces waiting answers, and errors leave tabs available", async () => {
  const app = await openUnit("mobile-workspace-drawer");
  await app.press(state("pages"));
  expect(app.count(id("waiting"))).toBe(1);
  await app.press(state("guest-error"));
  expect(app.count(id("guest-error"))).toBe(1);
  expect(app.count(id("tabs-files"))).toBe(1);
  await app.press(state("drawer"));
  await app.waitFor(id("dialog"));
  expect(app.accessibility(id("dialog"))?.role).toBe("dialog");
  await app.keyboard.press("escape");
  expect(probeCount(app, "close")).toBe(1);
  await app.waitUntil(() => app.count(id("dialog")) === 0);
});

test("Escape in Choose sections closes only that window, and the next Escape closes the drawer", async () => {
  const app = await openUnit("mobile-workspace-drawer");
  await app.press(state("drawer"));
  await app.waitFor(id("dialog"));
  await app.press(id("sections"));
  await app.waitFor("text:Panel sections");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("text:Panel sections") === 0);
  expect(probeCount(app, "close")).toBe(0);
  expect(app.count(id("dialog"))).toBe(1);
  await app.keyboard.press("escape");
  expect(probeCount(app, "close")).toBe(1);
});
