import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/projects-page/react.dark.layout.json";
import reactLight from "../../units/projects-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "projects-page";
const close = `id:${unit}-panel-close`;
const popup = `id:${unit}-close`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the selected project's page and close button match React in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(close);
    for (const id of [unit, `${unit}-panel-close`]) {
      const expected = reference.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
  });
}

test("close prompts for Beta and Cancel leaves it in the store", async () => {
  const app = await openUnit(unit);
  await app.waitFor(close);
  expect(app.accessibility(close)).toMatchObject({ role: "button", name: "Close project" });
  await app.press(close);
  await app.waitFor(`${popup}-popup`);
  expect(app.count(`role:dialog[Close Beta?] >> ${popup}-popup`)).toBe(1);
  expect(app.accessibility(`${popup}-decline`)).toMatchObject({ role: "button", name: "Cancel" });
  await app.press(`${popup}-decline`);
  await app.waitUntil(() => app.count(`${popup}-popup`) === 0);
  expect(probeCount(app, "close:beta")).toBe(0);
  expect(app.count(close)).toBe(1);
});

test("close confirmation calls the store for the displayed project", async () => {
  const app = await openUnit(unit);
  await app.waitFor(close);
  await app.press(close);
  await app.waitFor(`${popup}-action`);
  expect(app.accessibility(`${popup}-action`)).toMatchObject({ role: "button", name: "Close project" });
  await app.press(`${popup}-action`);
  await app.waitUntil(() => probeCount(app, "close:beta") === 1);
  expect(probeCount(app, "close:alpha")).toBe(0);
});

test("the appearance picker stays open while colours are picked and saved", async () => {
  const app = await openUnit(unit);
  await app.waitFor(close);
  const trigger = `id:${unit}-panel-header-appearance`;
  await app.press(trigger);
  for (const color of ["#e5484d", "#f76b15"]) {
    await app.waitFor(`label:Color ${color}`);
    await app.press(`label:Color ${color}`);
    await app.waitUntil(() => probeCount(app, `color:beta:${color}`) === 1);
    await app.wait(300);
    expect(app.count(`${trigger}-popup`)).toBe(1);
  }
});

test("invalid selection falls back to the first project; an empty list has no close action", async () => {
  const fallback = await openUnit(`${unit}-fallback`);
  await fallback.waitFor(`id:${unit}-fallback-panel-close`);
  await fallback.press(`id:${unit}-fallback-panel-close`);
  await fallback.waitFor("text:Close Alpha?");
  await fallback.keyboard.press("escape");
  await fallback.waitUntil(() => fallback.count(`id:${unit}-fallback-close-popup`) === 0);
  expect(probeCount(fallback, "close:alpha")).toBe(0);

  const empty = await openUnit(`${unit}-empty`);
  await empty.waitFor("text:No projects available.");
  expect(empty.count(`id:${unit}-empty-panel-close`)).toBe(0);
});

test("the desktop worktree button selects Alpha and closes Settings; mobile omits it", async () => {
  const desktop = await openUnit(`${unit}-worktrees`);
  const manage = `id:${unit}-worktrees-panel-worktrees-manage-open`;
  await desktop.waitFor(manage);
  expect(desktop.accessibility(manage)).toMatchObject({ role: "button", name: "Manage worktrees" });
  await desktop.press(manage);
  await desktop.waitUntil(() => probeCount(desktop, "settings:false") === 1 && probeCount(desktop, "worktrees:alpha") === 1);

  const mobile = await openUnit(`${unit}-mobile`, { width: 390 });
  await mobile.waitFor(`id:${unit}-mobile-panel-close`);
  expect(mobile.count(`id:${unit}-mobile-panel-worktrees-manage-open`)).toBe(0);
});

test("a pending setup command save keeps each project's commands separate", async () => {
  const alias = `${unit}-worktrees`;
  const app = await openUnit(alias);
  const first = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  const second = `id:${alias}-panel-worktrees-setup-commands-command-2-input`;
  await app.waitFor(first);
  expect([app.value(first), app.value(second)]).toEqual(["echo alpha-1", "echo alpha-2"]);
  await app.clear(first);
  await app.type(first, "echo alpha-1-edited");
  await app.keyboard.press("tab");
  const alpha = "write:/repo/alpha:echo alpha-1-edited|echo alpha-2";
  await app.waitUntil(() => probeCount(app, alpha) === 1);
  await app.press(`id:${alias}-beta`);
  await app.waitUntil(() => app.value(first) === "echo beta-1");
  await app.press(`id:${alias}-finish`);
  expect([app.value(first), app.value(second)]).toEqual(["echo beta-1", "echo beta-2"]);
  await app.clear(second);
  await app.type(second, "echo beta-2-edited");
  await app.keyboard.press("tab");
  await app.waitUntil(() => probeCount(app, "write:/repo/beta:echo beta-1|echo beta-2-edited") === 1);
  await app.press(`id:${alias}-alpha`);
  await app.waitUntil(() => app.value(first) === "echo alpha-1-edited");
  expect(app.value(second)).toBe("echo alpha-2");
  await app.press(`id:${alias}-beta`);
  await app.waitUntil(() => app.value(second) === "echo beta-2-edited");
  expect(app.value(first)).toBe("echo beta-1");
});
