import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { findCurrentRowIndex } from "@/apps/mobileSidebar/mobileCurrentRow";

import { mobileSessionListStates } from "../../src/ui/mobile-session-list.states";
import reactDark from "../../units/mobile-session-list/react.dark.layout.json";
import reactLight from "../../units/mobile-session-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "mobile-session-list";
const base = `id:${unit}-base`;
const search = `id:${unit}-search`;

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the list frame and marked rows have React's geometry, ${scheme}`, async () => {
    const app = await openUnit(unit, { height: 3000, colorScheme: scheme });
    await app.waitFor(`${base}-activity-control-0`);
    for (const state of mobileSessionListStates) {
      for (const id of [state.id, `${state.id}-${state.rows[0].key}`]) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        if (!expected) throw new Error(`React did not draw ${id}`);
        const layout = app.layout(`id:${id}`);
        expect(layout).not.toBeNull();
        expectReactBox({ id: expected?.testID, height: layout?.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    }
  });
}

test("activity and projects controls expand and collapse the right section", async () => {
  const app = await openUnit(unit);
  const activity = `${base}-activity-control-0`;
  await app.waitFor(activity);
  expect(app.accessibility(activity)).toMatchObject({ role: "button", name: "Collapse Current work", expanded: true });
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.accessibility(activity)).toMatchObject({ name: "Expand Current work", expanded: false });
  expect(probeCount(app, `${unit}-base:zone:work`)).toBe(1);
  const projects = `${base}-projects-control-0`;
  await app.press(projects);
  expect(app.accessibility(projects)).toMatchObject({ role: "button", name: "Expand Projects", expanded: false });
  expect(probeCount(app, `${unit}-base:caption:projects`)).toBe(1);
});

test("the project toggle and the new session button have separate actions", async () => {
  const app = await openUnit(unit);
  const toggle = `${base}-project-control-0-toggle`;
  await app.waitFor(toggle);
  expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Collapse Chamber", expanded: true });
  await app.press(toggle);
  expect(app.accessibility(toggle)).toMatchObject({ name: "Expand Chamber", expanded: false });
  expect(probeCount(app, `${unit}-base:project:chamber`)).toBe(1);
  const create = `${base}-project-control-2`;
  expect(app.accessibility(create)).toMatchObject({ role: "button", name: "New session in Chamber" });
  await app.press(create);
  await app.waitUntil(() => probeCount(app, `${unit}-base:close`) === 1);
  expect(probeCount(app, `${unit}-base:active:chamber`)).toBe(1);
  expect(probeCount(app, `${unit}-base:draft:chamber:/work/chamber:false`)).toBe(1);
  expect(probeCount(app, `${unit}-base:project:chamber`)).toBe(1);
});

test("search paging and archived disclosure target distinct sections", async () => {
  const app = await openUnit(unit, { height: 2600 });
  const more = `${search}-search-more-control-0`;
  await app.waitFor(more);
  expect(app.accessibility(more)?.role).toBe("button");
  await app.press(more);
  await app.press(`${search}-search-show-control-0`);
  expect(probeCount(app, `${unit}-search:load:active`)).toBe(1);
  expect(probeCount(app, `${unit}-search:reveal:archived`)).toBe(1);
});

test("empty states use the model content and section rows have distinct messages", async () => {
  const app = await openUnit(unit, { height: 3000 });
  await app.waitFor("text:No sidebar sessions");
  expect(app.texts()).toContain("No search results");
  expect(app.texts()).toContain("No archived sessions yet.");
  expect(app.texts()).toContain("Could not refresh sessions.");
  expect(app.count(`${base}-ignored-page`)).toBe(0);
});

test("opening targets the run, then session, then project, with no target for an empty list", () => {
  const rows = mobileSessionListStates[0].rows;
  expect(rows[findCurrentRowIndex(rows, { sessionId: "ses_chamber", runKey: "build", projectId: "chamber" })]?.key).toBe("run");
  expect(rows[findCurrentRowIndex(rows, { sessionId: "ses_chamber", runKey: null, projectId: "chamber" })]?.key).toBe("session");
  expect(rows[findCurrentRowIndex(rows, { sessionId: null, runKey: null, projectId: "chamber" })]?.key).toBe("project");
  expect(findCurrentRowIndex([], { sessionId: "ses_chamber", runKey: "build", projectId: "chamber" })).toBe(-1);
});
