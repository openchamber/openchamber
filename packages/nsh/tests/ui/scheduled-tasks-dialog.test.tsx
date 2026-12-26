import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { scheduledTaskLoadError, scheduledTaskLoopFile, scheduledTaskSession, scheduledTasksDialogStates } from "../../src/ui/scheduled-tasks-dialog.states";
import reactDark from "../../units/scheduled-tasks-dialog/react.dark.layout.json";
import reactLight from "../../units/scheduled-tasks-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "scheduled-tasks-dialog";
const base = `id:${unit}-base`;
const digest = `${base}-task-digest`;
const loop = `${base}-task-loop`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`each state has React's frame and list geometry, ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme, height: 5000 });
    await app.waitFor(`${digest}-name`);
    for (const { id } of scheduledTasksDialogStates) {
      for (const testID of [`${id}-frame`, `${id}-list`]) {
        const node = reference.nodes.find((candidate: ReferenceNode) => candidate.testID === testID);
        if (!node) throw new Error(`React did not draw ${testID}`);
        const selector = `id:${testID}`;
        const rendered = app.layout(selector);
        expect(rendered).not.toBeNull();
        expectReactBox({ id: node?.testID, height: rendered?.height }, { id: node?.testID, height: node.bounds.height });
        expectReactBox({ id: testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: testID, fill: node.background });
      }
    }
    for (const node of reference.nodes) {
      if (node.text && node.testID?.endsWith("-name")) expect(app.texts()).toContain(node.text);
    }
  });
}

test("empty, load failure and loading remain distinct", async () => {
  const app = await openUnit(unit, { height: 2000 });
  await app.waitFor(`id:${unit}-empty-empty`);
  expect(app.texts()).toContain("No scheduled tasks yet.");
  expect(app.count(`id:${unit}-loading-loading`)).toBe(1);
  expect(app.count(`id:${unit}-error-empty`)).toBe(1);
  expect(app.texts()).toContain(scheduledTaskLoadError);
});

test("a page scope changes the task list", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${digest}-name`);
  expect(app.accessibility(`${base}-scope-empty`)).toMatchObject({ role: "button", name: "Empty project" });
  await app.press(`${base}-scope-empty`);
  await app.waitFor(`${base}-empty`);
  expect(app.count(`${digest}-name`)).toBe(0);
});

test("Space toggles a checkbox with the React name and value", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${digest}-enabled`);
  expect(app.accessibility(`${digest}-enabled`)).toMatchObject({ role: "checkbox", name: "Pause Daily digest", checked: "true" });
  for (let index = 0; index < 8; index += 1) await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(probeCount(app, "save:base:digest:false")).toBe(0);
  await app.keyboard.press("space");
  await app.waitUntil(() => probeCount(app, "save:base:digest:false") === 1);
  await app.waitUntil(() => app.accessibility(`${digest}-enabled`)?.checked === "false");
  expect(app.accessibility(`${digest}-enabled`)?.name).toBe("Enable Daily digest");
});

test("the loop label toggles the loop file instead of saving a task definition", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${loop}-toggle-label`);
  await app.press(`${loop}-toggle-label`);
  await app.waitUntil(() => probeCount(app, "loop:base:loop:true") === 1);
  await app.waitUntil(() => app.accessibility(`${loop}-enabled`)?.checked === "true");
  expect(probeCount(app, "save:base:loop:true")).toBe(0);
});

test("a run disables task mutations and leaves Open session available", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${digest}-run`);
  expect(app.accessibility(`${digest}-run`)).toMatchObject({ role: "button", name: "Run now" });
  expect(app.accessibility(`${digest}-edit`)).toMatchObject({ role: "button", name: "Edit Daily digest" });
  expect(app.accessibility(`${digest}-delete`)).toMatchObject({ role: "button", name: "Delete Daily digest" });
  expect(app.accessibility(`${digest}-open`)).toMatchObject({ role: "button", name: "Open the session from the last run of Daily digest" });
  await app.press(`${digest}-run`);
  await app.waitUntil(() => probeCount(app, "run:base:digest") === 1);
  for (const control of ["enabled", "run", "edit", "delete"]) {
    const selector = `${digest}-${control}`;
    expect(app.accessibility(selector)?.disabled).toBe(true);
    await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  }
  await app.press(`${digest}-open`);
  await app.waitUntil(() => probeCount(app, `open:${scheduledTaskSession}`) === 1 && probeCount(app, "leave:session") === 1);
});

test("editing a loop opens its file in the owning directory", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${loop}-edit`);
  await app.press(`${loop}-edit`);
  await app.waitUntil(() => probeCount(app, `file:/projects/workbench:${scheduledTaskLoopFile}`) === 1 && probeCount(app, "leave:file") === 1);
});

test("deletion confirms the named task and removes it from the list", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${digest}-delete`);
  await app.press(`${digest}-delete`);
  await app.waitUntil(() => app.count(`${digest}-name`) === 0 && probeCount(app, "delete:base:digest") === 1);
  expect(app.count(`${loop}-name`)).toBe(1);
});

test("the mobile selector supports keyboard movement and restores focus on Escape", async () => {
  const app = await openUnit(unit, {}, { mobileOnly: "true" });
  const selector = `id:${unit}-narrow-project`;
  await app.waitFor(selector);
  expect(app.accessibility(selector)).toMatchObject({ role: "combobox", name: "Workbench" });
  await app.keyboard.press("tab");
  await app.keyboard.press("arrowdown");
  await app.waitFor(`${selector}-item-empty`);
  await app.keyboard.press("escape");
  await app.waitFor(`${selector}-item-empty`, { state: "gone" });
  await app.keyboard.press("arrowdown");
  await app.waitFor(`${selector}-item-empty`);
  await app.press(`${selector}-item-empty`);
  await app.waitFor(`id:${unit}-narrow-empty`);
  expect(app.accessibility(selector)?.name).toBe("Empty project");
});

test("New task is unavailable without a project", async () => {
  const app = await openUnit(`${unit}-no-scopes`);
  const selector = `id:${unit}-no-scopes-new`;
  await app.waitFor(selector);
  expect(app.accessibility(selector)).toMatchObject({ role: "button", name: "New task", disabled: true });
  await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(app.texts()).toContain("Select a project to manage scheduled tasks.");
});

test("the Arabic mobile view translates the New task button", async () => {
  const app = await openUnit(`${unit}-translated`);
  const selector = `id:${unit}-translated-new`;
  await app.waitFor(selector);
  expect(app.accessibility(selector)).toMatchObject({ role: "button", name: "مهمة جديدة", disabled: false });
});

test("New task and Edit open the corresponding editor, and Escape closes it", async () => {
  const app = await openUnit(unit);
  await app.waitFor(`${base}-new`);
  await app.press(`${base}-new`);
  await app.waitFor("text:New scheduled task");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("text:New scheduled task") === 0);
  await app.press(`${digest}-edit`);
  await app.waitFor("text:Edit scheduled task");
});
