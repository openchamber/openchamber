import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { commit, paths, reviewScopeError } from "../../src/ui/unified-review-scope-view.states";
import reactDark from "../../units/unified-review-scope-view/react.dark.layout.json";
import reactLight from "../../units/unified-review-scope-view/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const unit = "unified-review-scope-view";
const open = (state: string) => openUnit(unit, {}, { state });
const header = (path: string) => `id:review-scope-${path}-header`;

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`empty review pane matches React's bounds and fill, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "review-scope");
    expect(node).toBeDefined();
    const actual = app.layout("id:review-scope");
    expect(actual).not.toBeNull();
    expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
    expect(actual?.width).toBe(node?.bounds.width);
    expectReactBox({ id: "review-scope", fill: app.viewStyle("id:review-scope")?.backgroundColor ?? null }, {
      id: "review-scope", fill: node?.background,
    });
  });
}

test("loading, retry and filtered-empty states keep their own feedback", async () => {
  const pending = await open("branch-loading");
  expect(pending.count("id:review-scope-loading")).toBe(1);
  const failed = await open("branch-error");
  expect(failed.texts()).toContain(reviewScopeError);
  expect(failed.accessibility("id:review-scope-retry")?.label).toBe("Retry");
  await failed.press("id:review-scope-retry");
  expect(probeCount(failed, "retry:branch")).toBe(1);
  expect(failed.count("id:review-scope-error")).toBe(0);
  expect(failed.count(header(paths[0]))).toBe(1);
  const reviewed = await open("all-reviewed");
  expect(reviewed.count("id:review-scope-message")).toBe(1);
  expect(reviewed.count(header(paths[0]))).toBe(0);
});

test("the review button is disabled while submitting", async () => {
  const app = await open("branch-submitting");
  expect(app.accessibility("id:review-scope-review")?.role).toBe("button");
  expect(app.enabled("id:review-scope-review")).toBe(false);
  await pressDisabled(app, "id:review-scope-review");
  expect(probeCount(app, "start-review")).toBe(0);
});

test("selecting a commit passes its hash and opens the narrow accordion", async () => {
  const app = await open("commit-narrow");
  await app.press(`text:${commit.message}`);
  expect(probeCount(app, `commit:${commit.hash}`)).toBe(1);
  expect(app.count("id:review-scope-accordion")).toBe(1);
});

test("Alt stepping reveals the next offscreen PR file and review advances to the next unreviewed file", async () => {
  const app = await open("pr-stepping");
  await app.press("id:review-scope-pulls-pr-team/project#17");
  expect(probeCount(app, "pr:17")).toBe(1);

  await app.keyboard.press("alt+down");
  expect(app.accessibility(header(paths[0]))?.expanded).toBe(true);
  expect(app.accessibility(header(paths[1]))?.expanded).toBe(false);
  await app.keyboard.press("alt+down");
  await app.waitUntil(() => app.layout(header(paths[1]))?.clipped === false);
  expect(app.accessibility(header(paths[1]))?.expanded).toBe(true);
  expect(app.layout(header(paths[1]))?.clipped).toBe(false);
  await app.keyboard.press("alt+up");
  await app.keyboard.press("alt+down");
  await app.keyboard.press("alt+shift+down");
  expect(probeCount(app, `reviewed:${paths[0]}`)).toBe(0);
  expect(probeCount(app, `reviewed:${paths[1]}`)).toBe(1);
  expect(app.accessibility(header(paths[1]))?.expanded).toBe(false);
  expect(app.accessibility(header(paths[2]))?.expanded).toBe(true);
  await app.keyboard.press("alt+up");
  await app.keyboard.press("alt+up");
  await app.keyboard.press("alt+shift+down");
  expect(probeCount(app, `reviewed:${paths[0]}`)).toBe(1);
  expect(app.accessibility(header(paths[0]))?.expanded).toBe(false);
  expect(app.accessibility(header(paths[2]))?.expanded).toBe(true);
  await app.keyboard.press("alt+shift+down");
  expect(probeCount(app, `reviewed:${paths[2]}`)).toBe(1);
  expect(app.accessibility(header(paths[2]))?.expanded).toBe(false);
});
