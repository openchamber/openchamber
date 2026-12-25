import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { diffFileA, diffFileB, diffFileNavigationStates, diffFiles } from "../../src/ui/diff-file-navigation.states";
import theme from "../../theme/themes/openchamber.theme.json";
import reactDark from "../../units/diff-file-navigation/react.dark.layout.json";
import reactLight from "../../units/diff-file-navigation/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const tree = (target: string) => `id:diff-nav-tree-${target}`;
const row = (path: string) => tree(`file-${path}`);
const mark = (path: string) => tree(`review-${path}`);

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`all list and tree states match the React box and fill in ${scheme}`, async () => {
    const app = await openUnit("diff-file-navigation", { colorScheme: scheme });
    for (const state of diffFileNavigationStates) {
      const frame = `${state.id}-frame`;
      const expectedFrame = reference.nodes.find((node: { testID: string | null }) => node.testID === frame);
      expect(expectedFrame).toBeDefined();
      expect(app.count(`id:${frame}`)).toBe(1);
      expectReactBox({ id: frame, height: app.layout(`id:${frame}`)?.height }, { id: frame, height: expectedFrame?.bounds.height });
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === state.id);
      if (state.kind === "list" && state.empty) {
        expect(expected).toBeUndefined();
        expect(app.count(`id:${state.id}`)).toBe(0);
        continue;
      }
      expect(expected).toBeDefined();
      expect(app.count(`id:${state.id}`)).toBe(1);
      expectReactBox({ id: state.id, height: app.layout(`id:${state.id}`)?.height }, { id: state.id, height: expected?.bounds.height });
      expectReactBox({ id: state.id, fill: app.viewStyle(`id:${state.id}`)?.backgroundColor ?? null }, {
        id: state.id, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("deep/assets");
    expect(app.texts()).toContain("קובץ בדיקה.ts");
  });
}

test("marking or unmarking calls only review with the file path and no patch", async () => {
  const app = await openUnit("diff-file-navigation");
  expect(app.accessibility(mark(diffFileA))).toMatchObject({ role: "button", name: "Mark as reviewed", pressed: "false", disabled: false });
  expect(app.accessibility(mark(diffFileB))).toMatchObject({ role: "button", name: "Unmark as reviewed", pressed: "true", disabled: false });
  expect(app.accessibility(row(diffFileA))?.children.some((child) => child.role === "button")).toBe(false);
  await app.hover(row(diffFileA));
  await app.press(mark(diffFileA));
  expect(app.accessibility(mark(diffFileA))?.pressed).toBe("true");
  await app.press(mark(diffFileB));
  expect(app.accessibility(mark(diffFileB))?.pressed).toBe("false");
  expect(probeCount(app, `diff-nav-tree:review:${diffFileA}:null`)).toBe(1);
  expect(probeCount(app, `diff-nav-tree:review:${diffFileB}:null`)).toBe(1);
  expect(probeCount(app, `diff-nav-tree:select:${diffFileA}`)).toBe(0);
  expect(probeCount(app, `diff-nav-tree:select:${diffFileB}`)).toBe(0);
  await app.press(row(diffFileA));
  expect(probeCount(app, `diff-nav-tree:select:${diffFileA}`)).toBe(1);
  expect(probeCount(app, `diff-nav-tree:review:${diffFileA}:null`)).toBe(1);
});

test("a directory collapses only its descendants and external selection reopens it", async () => {
  const app = await openUnit("diff-file-navigation");
  const folder = tree("directory-src");
  expect(app.accessibility(folder)).toMatchObject({ role: "button", expanded: true, disabled: false });
  await app.press(folder);
  expect(app.accessibility(folder)?.expanded).toBe(false);
  expect(app.count(row(diffFileA))).toBe(0);
  expect(app.count(row("README.md"))).toBe(1);
  await app.press(tree("pick"));
  expect(app.accessibility(folder)?.expanded).toBe(true);
  expect(app.accessibility(row(diffFileB))?.selected).toBe(true);
  expect(probeCount(app, `diff-nav-tree:select:${diffFileB}`)).toBe(0);
});

test("keyboard activation selects the next visible file in the flat list", async () => {
  const app = await openUnit("diff-file-navigation");
  expect(app.accessibility(`id:diff-nav-list-file-${diffFileA}`)).toMatchObject({ role: "button", name: diffFileA, disabled: false });
  await app.keyboard.press("tab");
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitFor("id:diff-nav-list-action");
  expect(app.texts()).toContain(`Opened ${diffFileB}`);
  expect(probeCount(app, `diff-nav-list:select:${diffFileB}`)).toBe(1);
});

for (const scheme of ["light", "dark"] as const) {
  test(`change letters carry the colour of their state in the list and the tree in ${scheme}`, async () => {
    const app = await openUnit("diff-file-navigation", { colorScheme: scheme });
    const colours = theme.cssVars[scheme];
    for (const id of ["diff-nav-list", "diff-nav-tree"]) {
      for (const { path, working_dir } of diffFiles.filter((file) => !file.path.includes(file.working_dir))) {
        const expected = { M: colours["status-warning"], D: colours["status-error"], "?": colours["muted-foreground"] }[working_dir];
        expect({ id, path, color: app.spanStyle(`id:${id}-file-${path} >> text:${working_dir}`).color }).toEqual({ id, path, color: expected });
      }
    }
  });
}

test("a long name widens its row and leaves the review mark at the pane's end", async () => {
  const app = await openUnit("diff-file-navigation");
  const long = "src/deep/assets/a-very-long-file-that-must-truncate-in-the-sidebar.ts";
  const pane = app.layout("id:diff-nav-tree-frame");
  const button = app.layout(mark(long));
  if (!pane || !button) throw new Error("the tree is not on screen");
  expect(app.layout(row(long))?.width).toBeGreaterThan(pane.width);
  expect(app.layout(row(diffFileA))?.width).toBe(app.layout(row(long))?.width);
  expect(button.x + button.width).toBeLessThanOrEqual(pane.x + pane.width);
  expect(button.x).toBeGreaterThan(pane.x + pane.width - 48);
});
