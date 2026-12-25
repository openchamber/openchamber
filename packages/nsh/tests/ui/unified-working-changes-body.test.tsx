import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import { workingEntryKey, workingFileHeaderTestId } from "@/components/views/git/workingEntry";

import { firstPath, nestedPath, nestedRoot, secondPath, workingRoot } from "../../src/ui/unified-working-changes-body.states";
import reactDark from "../../units/unified-working-changes-body/react.dark.layout.json";
import reactLight from "../../units/unified-working-changes-body/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "unified-working-changes-body";
const open = (state: string) => openUnit(unit, {}, { state });
const keyOf = (path: string, repository = workingRoot) => workingEntryKey({ repository, section: "unstaged", path });
const header = (path: string) => `id:${workingFileHeaderTestId(path, false)}`;
const row = (path: string, repository = workingRoot) => `id:changes-body-${keyOf(path, repository)}`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the working panel and rendered file match React's height, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const id of ["changes-body", `changes-body-${keyOf(firstPath)}`]) {
      const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === id);
      expect(node).toBeDefined();
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
    }
  });
}

test("all-reviewed keeps both repository rows, while a single repository shows just the note", async () => {
  const multiple = await open("all-reviewed");
  expect(multiple.count("id:changes-body-repo-0")).toBe(1);
  expect(multiple.count("id:changes-body-repo-1")).toBe(1);
  expect(multiple.count(row(firstPath))).toBe(0);
  expect(multiple.count(row(nestedPath, nestedRoot))).toBe(0);
  expect(multiple.texts()).toContain("All files reviewed");
  const single = await open("single-reviewed");
  expect(single.count("id:changes-body-repo-0")).toBe(0);
  expect(single.count(row(firstPath))).toBe(0);
  expect(single.texts()).toContain("All files reviewed");
});

test("repository counts reflect only the unreviewed rows", async () => {
  const app = await open("reviewed-count");
  expect(app.count(row(firstPath))).toBe(1);
  expect(app.count(row(secondPath))).toBe(0);
  expect(app.count(row(nestedPath, nestedRoot))).toBe(1);
  for (const repository of [0, 1]) expect(app.accessibility(`id:changes-body-repo-${repository}-count`)?.label).toBe("1 changed file");
});

test("a requested reviewed file reopens its folded repository and clears the filter", async () => {
  const app = await open("focus");
  await app.press("id:changes-body-repo-1-toggle");
  expect(app.count(row(nestedPath, nestedRoot))).toBe(0);
  await app.press("id:focus-fixture");
  expect(app.count(row("src/app.ts", nestedRoot))).toBe(1);
  expect(app.accessibility(`${row(nestedPath, nestedRoot)} >> ${header(`web/${nestedPath}`)}`)?.expanded).toBe(true);
  expect(probeCount(app, "filter:false")).toBe(1);
  expect(probeCount(app, `selected:${nestedRoot}:${nestedPath}`)).toBe(1);
});

test("an unstaged-only repository omits the Changes group header and stages all of its own files", async () => {
  const app = await open("nested");
  expect(app.count(`id:changes-body-unstaged:${nestedRoot.length}:${nestedRoot}-group`)).toBe(0);
  const selector = "id:changes-body-repo-1-stage-all";
  expect(app.accessibility(selector)?.label).toBe("Stage all in web");
  await app.press(selector);
  expect(probeCount(app, `stage:old:${nestedRoot}:${nestedPath},src/app.ts`)).toBe(1);
});

test("a refreshed row shows new counts and calls its latest handler with the current file", async () => {
  const app = await open("refresh");
  expect(app.count(`${row(firstPath)} >> text:+5 −1`)).toBe(1);
  await app.press("id:refresh-fixture");
  expect(app.count(`${row(firstPath)} >> text:+9 −1`)).toBe(1);
  expect(app.count(`${row(secondPath)} >> text:+2 −1`)).toBe(1);
  expect(app.accessibility(`${row(secondPath)}-stage`)?.label).toBe(`Stage ${secondPath}`);
  await app.press(`${row(secondPath)}-stage`);
  expect(probeCount(app, `stage:new:${workingRoot}:${secondPath}`)).toBe(1);
  expect(probeCount(app, `stage:old:${workingRoot}:${secondPath}`)).toBe(0);
  await app.press(`${row(firstPath)} >> ${header(firstPath)}`);
  expect(probeCount(app, `expanded:new:${keyOf(firstPath)}:true`)).toBe(1);
  expect(probeCount(app, `selected:${workingRoot}:${firstPath}`)).toBe(1);
});

test("revert all deduplicates and scopes the action after confirmation", async () => {
  const app = await open("nested");
  await app.press("id:changes-body-revert-all");
  expect(probeCount(app, `revert-all:${workingRoot}:${firstPath},${secondPath}`)).toBe(0);
  await app.press("id:changes-body-confirm-action");
  expect(probeCount(app, `revert-all:${workingRoot}:${firstPath},${secondPath}`)).toBe(1);
  expect(probeCount(app, `revert-all:${nestedRoot}:${nestedPath},src/app.ts`)).toBe(0);
  const busy = await open("reverting");
  expect(busy.enabled("id:changes-body-revert-all")).toBe(false);
});

test("file stepping keys do nothing while a confirmation dialog is open, as React rejects shortcuts from dialogs", async () => {
  const app = await open("nested");
  const first = `selected:${workingRoot}:${firstPath}`;
  await app.press("id:changes-body-revert-all");
  await app.waitFor("id:changes-body-confirm-decline");
  await app.keyboard.press("alt+down");
  await app.keyboard.press("alt+shift+down");
  expect(probeCount(app, first)).toBe(0);
  await app.press("id:changes-body-confirm-decline");
  expect(app.count("id:changes-body-confirm-decline")).toBe(0);
  await app.keyboard.press("alt+down");
  expect(probeCount(app, first)).toBe(1);
});

test("the expanded panel lists its files in folders, and marking one there keeps the focus on its button", async () => {
  const app = await open("wide");
  expect(app.count("id:changes-body-sidebar >> label:Collapse directory docs")).toBe(1);
  expect(app.count("id:changes-body-sidebar >> label:Collapse directory src")).toBe(2);
  for (let stop = 0; stop < 11; stop++) await app.keyboard.press("tab");
  for (const count of [1, 2, 3]) {
    await app.keyboard.press("enter");
    expect(probeCount(app, `review:${workingRoot}:docs/staged.md`)).toBe(count);
  }
});
