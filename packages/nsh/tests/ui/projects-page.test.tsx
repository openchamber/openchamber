import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import reactDark from "../../units/projects-page/react.dark.layout.json";
import reactLight from "../../units/projects-page/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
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

const probeLines = (app: App, prefix: string) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));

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

test("Enter saves an edited command once", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const field = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  const write = "write:/repo/alpha:make all|echo alpha-2";
  await app.waitFor(field);
  await app.clear(field);
  await app.type(field, "make all");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, write) > 0);
  await app.press(`id:${alias}-finish`);
  expect(probeCount(app, write)).toBe(1);
});

test("Escape in a command saves what is typed once and closes Settings", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const field = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  const write = "write:/repo/alpha:half typed|echo alpha-2";
  await app.waitFor(field);
  await app.clear(field);
  await app.type(field, "half typed");
  await app.keyboard.press("escape");
  await app.waitUntil(() => probeCount(app, "settings:false") > 0);
  await app.keyboard.press("tab");
  await app.press(`id:${alias}-finish`);
  expect(probeCount(app, write)).toBe(1);
  expect(probeCount(app, "settings:false")).toBe(1);
});

test("a command save that lands while the next command is typed leaves that field alone", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const field = (position: number) => `id:${alias}-panel-worktrees-setup-commands-command-${position}-input`;
  await app.waitFor(field(1));
  await app.clear(field(1));
  await app.type(field(1), "echo alpha-1-edited");
  await app.keyboard.press("tab");
  await app.waitUntil(() => probeCount(app, "write:/repo/alpha:echo alpha-1-edited|echo alpha-2") === 1);
  await app.clear(field(2));
  await app.type(field(2), "half typed");
  await app.hover(`id:${alias}-finish-on-hover`);
  await app.waitUntil(() => probeCount(app, "landed:/repo/alpha") === 1);
  expect(app.value(field(2))).toBe("half typed");
});

test("a press on another tab saves the command being typed once", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const field = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  const write = "write:/repo/alpha:left behind|echo alpha-2";
  await app.waitFor(field);
  await app.clear(field);
  await app.type(field, "left behind");
  await app.press("text:Actions");
  await app.waitUntil(() => app.count(field) === 0 && probeCount(app, write) > 0);
  await app.press(`id:${alias}-finish`);
  expect(probeCount(app, write)).toBe(1);
});

test("a project that changes under a typed command leaves both projects' commands alone", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const field = `id:${alias}-panel-worktrees-setup-commands-command-1-input`;
  await app.waitFor(field);
  await app.clear(field);
  await app.type(field, "half typed");
  await app.hover(`id:${alias}-beta-on-hover`);
  await app.waitUntil(() => app.value(field) === "echo beta-1");
  await app.keyboard.press("tab");
  expect(probeCount(app, "write:/repo/alpha:half typed|echo alpha-2")).toBe(0);
  expect(probeCount(app, "write:/repo/beta:half typed|echo alpha-2")).toBe(0);
  expect(probeCount(app, "write:/repo/beta:half typed|echo beta-2")).toBe(0);
});

test("an environment command saved in one project runs there after another is selected", async () => {
  const alias = "projects-page-environment";
  const app = await openUnit(alias, {}, { environment: "held" });
  const field = `id:${alias}-panel-environment-command-input`;
  await app.waitUntil(() => app.count(field) > 0 && app.enabled(field));
  await app.type(field, "direnv export json");
  await app.press(`id:${alias}-panel-environment-command-save`);
  await app.waitUntil(() => probeCount(app, "environment:update:beta") === 1);
  await app.press(`id:${alias}-alpha`);
  await app.press(`id:${alias}-finish`);
  await app.waitUntil(() => probeCount(app, "environment:reload:beta") + probeCount(app, "environment:reload:alpha") > 0);
  expect(probeCount(app, "environment:reload:beta")).toBe(1);
  expect(probeCount(app, "environment:reload:alpha")).toBe(0);
});

for (const { name, tab, add, field } of [
  { name: "setup command", tab: null, add: null, field: "worktrees-setup-commands-command-1-input" },
  { name: "new setup command", tab: null, add: "worktrees-setup-commands-add", field: "worktrees-setup-commands-new-command" },
  { name: "teardown command", tab: null, add: "worktrees-teardown-commands-add", field: "worktrees-teardown-commands-new-command" },
  { name: "worktree create command", tab: null, add: null, field: "worktrees-create-command-input" },
  { name: "repository plans folder", tab: "text:General", add: null, field: "general-plans-dir" },
]) {
  test(`${name}: text typed in a project that is then removed elsewhere is saved to no project`, async () => {
    const alias = "projects-page-worktrees";
    const app = await openUnit(alias);
    const part = (id: string) => `id:${alias}-panel-${id}`;
    if (tab) await app.press(tab);
    if (add) await app.press(part(add));
    await app.waitFor(part(field));
    await app.type(part(field), "zq");
    expect(app.value(part(field))).toContain("zq");
    await app.keyboard.press("mod+shift+x");
    await app.waitUntil(() => app.shows("text:/^\\/repo\\/beta$/"));
    await app.press(`id:${alias}-finish`);
    expect(probeLines(app, "write:")).toEqual([]);
  });
}

test("a shared action removed after another project is selected leaves only the first project", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias);
  const actions = `id:${alias}-panel-actions`;
  await app.press("text:Actions");
  await app.press(`${actions}-action-team-menu-trigger`);
  await app.press(`${actions}-action-team-menu-1`);
  await app.waitFor(`${actions}-confirm-popup`);
  await app.keyboard.press("mod+shift+b");
  await app.waitUntil(() => app.shows("text:/^\\/repo\\/beta$/"));
  await app.press(`${actions}-confirm-action`);
  await app.waitUntil(() => probeLines(app, "write:").length > 0);
  expect(probeLines(app, "write:")).toEqual(["write:/repo/alpha:actions:0"]);
  await app.waitUntil(() => !app.shows(`${actions}-confirm-popup`));
  expect(app.shows("text:Team check /repo/beta")).toBe(true);
  await app.press(`id:${alias}-alpha`);
  await app.waitUntil(() => app.shows("text:/^\\/repo\\/alpha$/"));
  expect(app.count("text:Team check /repo/alpha")).toBe(0);
});

test("a shared action removal still being saved when another project is selected changes only the first project", async () => {
  const alias = "projects-page-worktrees";
  const app = await openUnit(alias, {}, { actions: "held" });
  const actions = `id:${alias}-panel-actions`;
  await app.press("text:Actions");
  await app.press(`${actions}-action-team-menu-trigger`);
  await app.press(`${actions}-action-team-menu-1`);
  await app.waitFor(`${actions}-confirm-popup`);
  await app.press(`${actions}-confirm-action`);
  await app.waitUntil(() => probeLines(app, "write:").length > 0);
  await app.waitUntil(() => !app.shows(`${actions}-confirm-popup`));
  await app.press(`id:${alias}-beta`);
  await app.waitUntil(() => app.shows("text:/^\\/repo\\/beta$/"));
  expect(probeCount(app, "landed:/repo/alpha:actions")).toBe(0);
  await app.press(`id:${alias}-finish`);
  await app.waitUntil(() => probeLines(app, "landed:").length > 0);
  expect(probeLines(app, "landed:")).toEqual(["landed:/repo/alpha:actions"]);
  expect(probeLines(app, "write:")).toEqual(["write:/repo/alpha:actions:0"]);
  expect(app.shows("text:Team check /repo/beta")).toBe(true);
  await app.press(`id:${alias}-alpha`);
  await app.waitUntil(() => app.shows("text:/^\\/repo\\/alpha$/"));
  expect(app.count("text:Team check /repo/alpha")).toBe(0);
});
