import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { sourceBoardPickersStates } from "../../src/ui/source-board-pickers.states";
import reactDark from "../../units/source-board-pickers/react.dark.layout.json";
import reactLight from "../../units/source-board-pickers/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "source-board-pickers";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`each visible picker has its React height and fill, ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    for (const state of sourceBoardPickersStates) {
      const id = state.kind === "container" && !state.mapping && state.accountState !== "accounts" ? `${state.id}-frame` : state.id;
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
  });
}

test("a long account and group name stays inside its picker", async () => {
  const app = await openUnit(unit);
  const button = app.layout("id:board-account-success");
  const account = app.layout("id:board-account-success >> text:Primary · primary.example.test /");
  const group = app.layout("id:board-account-success >> text:All groups");
  if (!button || !account || !group) throw new Error("The account picker is missing");
  expect(button.width).toBe(256);
  expect(account.x + account.width).toBeLessThan(group.x);
  // The 16 px arrow, its 6 px gap and the button's 8 px padding follow the group.
  expect(group.x + group.width).toBeLessThanOrEqual(button.x + button.width - 30);
});

test("the repository picker names the current path or all repositories on desktop and mobile", async () => {
  const app = await openUnit(unit);
  for (const [id, label] of [
    ["board-repo", "team/api"],
    ["board-repo-all-selected", "All repositories"],
    ["board-repo-sheet", "team/api"],
    ["board-repo-sheet-all-selected", "All repositories"],
  ]) {
    expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: "Repository", disabled: false });
    expect(app.count(`id:${id} >> text:${label}`)).toBe(1);
  }
});

test("repository search auto-focuses, picks by Enter, and opens again with a clean query", async () => {
  const app = await openUnit(unit);
  for (let count = 0; count < 4; count += 1) await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("id:board-repo-popup");
  await app.type("id:board-repo-root", "app");
  expect(app.count("id:board-repo-all")).toBe(0);
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "board-repo:/work/app") === 1);
  expect(app.count("id:board-repo >> text:app")).toBe(1);
  await app.keyboard.press("enter");
  await app.waitFor("id:board-repo-all");
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:board-repo-popup") === 0);
});

test("the null row selects all repositories and a sheet can show no candidates", async () => {
  const app = await openUnit(unit);
  await app.press("id:board-repo-sheet");
  await app.waitFor("id:board-repo-sheet-all");
  expect(app.accessibility("id:board-repo-sheet-all")).toMatchObject({ role: "button", name: "All repositories" });
  await app.press("id:board-repo-sheet-all");
  await app.waitUntil(() => probeCount(app, "board-repo-sheet:null") === 1);
  expect(app.count("id:board-repo-sheet >> text:All repositories")).toBe(1);
  await app.press("id:board-repo-sheet-empty");
  await app.waitFor("text:No repositories found");
});

test("keyboard navigation starts at the selected project and reports the new project ID", async () => {
  const app = await openUnit(unit);
  expect(app.accessibility("id:board-project")).toMatchObject({ role: "button", name: "Project" });
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("id:board-project-api");
  expect(app.accessibility("id:board-project-popup")).toMatchObject({ role: "dialog", name: "Project" });
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "board-project:api") === 1);
  expect(app.count("id:board-project >> text:Team API")).toBe(1);
});

test("project results disappear for an unmatched query and Escape returns to the trigger", async () => {
  const app = await openUnit(unit);
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("id:board-project-api");
  await app.type("id:board-project-root", "no matching project");
  await app.waitFor("id:board-project-empty");
  expect(app.count("id:board-project-api")).toBe(0);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count("id:board-project-popup") === 0);
  await app.keyboard.press("enter");
  await app.waitFor("id:board-project-api");
});

test("the project sheet shows the project list", async () => {
  const app = await openUnit(unit);
  await app.press("id:board-project-sheet");
  await app.waitFor("text:Search projects...");
});

test("the container trigger renders before accounts load and while disconnected", async () => {
  const app = await openUnit(unit);
  expect(app.count("id:board-container-unloaded >> text:All teams")).toBe(1);
  expect(app.count("id:board-container-disconnected >> text:All groups")).toBe(1);
  expect(app.count("id:board-container-hidden")).toBe(0);
});

test("container rows are ordered and indented by project, board and sprint", async () => {
  const app = await openUnit(unit);
  await app.press("id:board-container-selected");
  const prefix = "id:board-container-selected";
  await app.waitFor(`${prefix}-s-1`);
  const rows = ["all", "p-1", "b-1", "s-1"].map((suffix) => app.layout(`${prefix}-${suffix}`));
  const [all, project, board, sprint] = rows;
  if (!all || !project || !board || !sprint) throw new Error("A container row is missing");
  expect([all.y < project.y, project.y < board.y, board.y < sprint.y]).toEqual([true, true, true]);
  expect([all.x - project.x, board.x - project.x, sprint.x - project.x]).toEqual([0, 12, 24]);
  expect(app.accessibility(`${prefix}-s-1`)).toMatchObject({ role: "menuitemradio", name: "Sprint 1", checked: "true" });
  await app.press(`${prefix}-all`);
  await app.waitUntil(() => probeCount(app, "board-container-selected:null") === 1);
});

test("account switching uses provider and account ID and publishes the new active label", async () => {
  const app = await openUnit(unit);
  await app.press("id:board-account-success");
  await app.waitFor("id:board-account-success-account-b");
  expect(app.accessibility("id:board-account-success-account-b")).toMatchObject({ role: "menuitemradio", name: "Secondary · secondary.example.test" });
  await app.press("id:board-account-success-account-b");
  await app.waitUntil(() => probeCount(app, "activate:multi:b") === 1 && probeCount(app, "switched:multi") === 1);
  expect(app.count("id:board-account-success >> text:Secondary · secondary.example.test /")).toBe(1);
});

test("a rejected account switch leaves the current account active; a pending switch disables the trigger", async () => {
  const app = await openUnit(unit);
  await app.press("id:board-account-error");
  await app.press("id:board-account-error-account-b");
  await app.waitFor("text:The tracker refused the account switch");
  expect(probeCount(app, "switched:multi-error")).toBe(0);
  expect(app.count("id:board-account-error >> text:Primary · primary.example.test /")).toBe(1);
  await app.keyboard.press("escape");
  await app.press("id:board-account-pending");
  await app.press("id:board-account-pending-account-b");
  await app.waitUntil(() => probeCount(app, "activate:multi-pending:b") === 1);
  expect(app.accessibility("id:board-account-pending")?.disabled).toBe(true);
  expect(probeCount(app, "switched:multi-pending")).toBe(0);
});
