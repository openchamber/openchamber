import { expect, test } from "nsh/test";

import { PROJECT_MACHINE, PROJECT_MACHINE_DIRECTORY, PROJECT_SELECTOR } from "../../src/ui/settings-project-selector.states";
import reactDark from "../../units/settings-project-selector/react.dark.layout.json";
import reactLight from "../../units/settings-project-selector/react.light.layout.json";
import { withoutTriggerSheen } from "../helpers/react-box";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const trigger = `id:${PROJECT_SELECTOR}`;
const frame = `${PROJECT_SELECTOR}-frame`;
const sheet = "role:dialog[Project]";
const sheetRow = (id: string) => `id:${PROJECT_SELECTOR}-sheet-project-${id}`;
const item = (id: string) => `id:${PROJECT_SELECTOR}-item-${id}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
  test(`the trigger and frame match React in ${scheme}`, async () => {
    const app = await openUnit(PROJECT_SELECTOR, { colorScheme: scheme });
    const ids = [frame, PROJECT_SELECTOR];
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    expectHeightsAndFills(app, reference, ids);
  });
}

test("the desktop selector opens by keyboard, chooses a project, and Escape leaves the choice alone", async () => {
  const app = await openUnit(PROJECT_SELECTOR);
  expect(app.accessibility(trigger)?.label).toBe("Switch project");
  expect(app.accessibility(trigger)?.role).toBe("combobox");
  for (let step = 0; step < 12 && app.count(item("project-1")) === 0; step++) {
    await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
  }
  expect(app.count(item("project-1"))).toBe(1);
  await app.keyboard.press("escape");
  await app.waitFor(item("project-1"), { state: "gone" });
  await app.keyboard.press("enter");
  await app.waitFor(item("project-1"));
  await app.press(item("project-1"));
  expect(probeCount(app, JSON.stringify(["opencode", null, "/projects/1", "project-0"]))).toBe(1);
  expect(app.texts()).toContain("Project 01");
});

test("the mobile sheet lists all 55 projects in sidebar order and changes only the Settings directory", async () => {
  const app = await openUnit(PROJECT_SELECTOR, {}, { state: "mobile" });
  expect(app.texts()).toContain("Project 00");
  expect(app.accessibility(trigger)?.role).toBe("button");
  expect(app.accessibility(trigger)?.expanded).toBe(false);
  await app.press(trigger);
  await app.waitFor(sheet);
  expect(app.accessibility(trigger)?.expanded).toBe(true);
  const labels = app.texts().filter((text) => /^Project \d\d$/.test(text));
  const rows = labels.slice(-55);
  expect(rows).toEqual(Array.from({ length: 55 }, (_, index) => `Project ${String(index).padStart(2, "0")}`));
  await app.scrollTo?.(sheetRow("project-54"));
  await app.press(sheetRow("project-54"));
  expect(probeCount(app, JSON.stringify(["opencode", null, "/projects/54", "project-0"]))).toBe(1);
  await app.waitFor(sheet, { state: "gone" });
  expect(app.texts()).toContain("Project 54");
  await app.press(`id:${PROJECT_SELECTOR}-state-none`);
  await app.waitFor(trigger, { state: "gone" });
});

test("mobile search filters projects and Escape closes the sheet without selecting", async () => {
  const app = await openUnit(PROJECT_SELECTOR, {}, { state: "mobile" });
  await app.press(trigger);
  expect(app.count(sheetRow("project-1"))).toBe(1);
  await app.type("label:Search projects...", "Project 54");
  await app.waitFor(sheetRow("project-1"), { state: "gone" });
  expect(app.count(sheetRow("project-54"))).toBe(1);
  await app.keyboard.press("escape");
  await app.waitFor(sheet, { state: "gone" });
  expect(probeCount(app, JSON.stringify(["opencode", null, "/projects/54", "project-0"]))).toBe(0);
  expect(app.texts()).toContain("Project 00");
});

test("a paired-machine checkout starts selected and Global retains the machine and Settings area", async () => {
  const app = await openUnit(PROJECT_SELECTOR, {}, { state: "paired" });
  expect(app.texts()).toContain("Remote checkout");
  await app.press(trigger);
  await app.press(item("machine-only"));
  expect(probeCount(app, JSON.stringify(["library", PROJECT_MACHINE, null, PROJECT_MACHINE_DIRECTORY]))).toBe(1);
  expect(probeCount(app, JSON.stringify(["usage", PROJECT_MACHINE, null, PROJECT_MACHINE_DIRECTORY]))).toBe(0);
  expect(app.texts()).toContain("Global");
});

test("the selector hides in VS Code and shows the fallback label for unlisted checkouts", async () => {
  const vscode = await openUnit(PROJECT_SELECTOR, {}, { state: "vscode" });
  expect(vscode.count(trigger)).toBe(0);
  const unlisted = await openUnit(PROJECT_SELECTOR, {}, { state: "unlisted" });
  expect(unlisted.count(trigger)).toBe(1);
  expect(unlisted.texts()).toContain("/worktrees/feature");
});
