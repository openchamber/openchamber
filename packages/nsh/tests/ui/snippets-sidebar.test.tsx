import { expect, test } from "nsh/test";

import { SNIPPETS_ID } from "../../src/ui/snippets-sidebar.states";
import reactDark from "../../units/snippets-sidebar/react.dark.layout.json";
import reactLight from "../../units/snippets-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const ID = SNIPPETS_ID;
const part = (name: string) => `id:${ID}-${name}`;
const openState = (state: string) => openUnit(ID, {}, { state });

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the sidebar and snippet rows match React in ${scheme}`, async () => {
    const app = await openUnit(ID, { colorScheme: scheme });
    const ids = [ID, `${ID}-project-cleanup`, `${ID}-project-release`, `${ID}-global-audit`, `${ID}-global-review`];
    for (const id of ids) expect(reference.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
    expectHeightsAndFills(app, reference, ids);
  });
}

test("project and global groups are separately sorted and describe content when description is absent", async () => {
  const app = await openState("mixed");
  expect(app.texts().filter((text) => /^#/.test(text))).toEqual(["#cleanup", "#release", "#audit", "#review"]);
  expect(app.texts().join(" ")).toContain("Check the configuration. Remove unused settings");
  expect(app.texts()).toContain("Summarize the important changes");
  expect(app.accessibility(part("project-cleanup"))?.role).toBe("button");
  expect(app.count(part("project-cleanup-more"))).toBe(0);
  const empty = await openState("empty");
  expect(empty.count(part("project"))).toBe(0);
  expect(empty.count(part("global"))).toBe(0);
  expect(empty.enabled(part("create"))).toBe(true);
});

test("selecting an already selected snippet leaves its edits alone", async () => {
  const app = await openState("unsaved");
  await app.press(part("project-cleanup"));
  expect(app.count(part("discard-dialog"))).toBe(0);
  expect(probeCount(app, "draft:cleared")).toBe(0);
  expect(probeCount(app, "item-selected")).toBe(1);
});

test("Escape keeps the dirty snippet and confirmation selects the new snippet", async () => {
  const app = await openState("unsaved");
  await app.press(part("project-release"));
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Discard unsaved changes?" });
  expect(app.texts().join(" ")).toContain("cleanup");
  await app.keyboard.press("escape");
  expect(app.count(part("discard-dialog"))).toBe(0);
  expect(probeCount(app, "selected:release")).toBe(0);
  await app.press(part("project-release"));
  await app.press(part("discard-confirm"));
  expect(probeCount(app, "draft:cleared")).toBe(1);
  expect(probeCount(app, "selected:release")).toBe(1);
  expect(app.accessibility(part("project-release"))?.selected).toBe(true);
});

test("creating a snippet skips an occupied alias and opens a global draft", async () => {
  const app = await openState("mixed");
  expect(app.accessibility(part("create"))?.label).toBe("Create snippet");
  await app.press(part("create"));
  expect(probeCount(app, "draft:new-snippet-2:global")).toBe(1);
  expect(probeCount(app, "selected:new-snippet-2")).toBe(1);
  expect(probeCount(app, "item-selected")).toBe(1);
});

test("right-click Delete asks for confirmation, cancellation keeps the item, confirmation removes it", async () => {
  const app = await openState("mixed");
  const row = part("project-cleanup");
  await app.rightClick(row);
  await app.press(part("project-cleanup-context-delete"));
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Delete snippet?" });
  expect(app.texts().join(" ")).toContain("permanently delete #cleanup");
  await app.press(part("delete-cancel"));
  expect(app.count(row)).toBe(1);
  expect(probeCount(app, "delete:cleanup")).toBe(0);
  await app.rightClick(row);
  await app.press(part("project-cleanup-context-delete"));
  await app.press(part("delete-confirm"));
  expect(probeCount(app, "delete:cleanup")).toBe(1);
  expect(app.count(row)).toBe(0);
});

test("More exposes Delete on a coarse pointer and a failed removal leaves the prompt open", async () => {
  const app = await openState("delete-fails");
  const more = part("global-audit-more");
  expect(app.accessibility(more)?.label).toContain("audit");
  await app.press(more);
  await app.press(part("global-audit-more-delete"));
  await app.press(part("delete-confirm"));
  expect(probeCount(app, "delete:audit")).toBe(1);
  expect(app.count(part("delete-dialog"))).toBe(1);
  expect(app.enabled(part("delete-confirm"))).toBe(true);
  await app.press(part("delete-cancel"));
  expect(app.count(part("global-audit"))).toBe(1);
});
