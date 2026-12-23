import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { fixturePull, fixtureTrackerItem, repositoryFailure, trackerFailure } from "../../src/ui/tracker-item-view.states";
import reactDark from "../../units/tracker-item-view/react.dark.layout.json";
import reactLight from "../../units/tracker-item-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "tracker-item-view";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the unavailable view and external button match React in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(`id:${unit}-action`);
    for (const id of [unit, `${unit}-message`, `${unit}-action`]) {
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
      if (!expected) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
    }
  });
}

test("Open in browser sends the current URL once", async () => {
  const app = await openUnit(unit);
  const button = `id:${unit}-action`;
  await app.waitFor(button);
  expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Open in browser", disabled: false });
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "browser:https://example.test/path") === 1);
});

test("loading does not show Retry or Open in browser", async () => {
  for (const kind of ["tracker", "repository"]) {
    const alias = `${unit}-${kind}-loading`;
    const app = await openUnit(alias);
    await app.waitFor(`id:${alias}-message`);
    expect(app.count(`id:${alias}-action`)).toBe(0);
  }
});

test("tracker, repository and discovery failures retry the corresponding read", async () => {
  for (const [variant, message, title] of [
    ["tracker-failed", trackerFailure, fixtureTrackerItem.title],
    ["repository-error", repositoryFailure, fixturePull.title],
    ["discovery-failed", "Could not scan for Git repositories", fixturePull.title],
  ]) {
    const alias = `${unit}-${variant}`;
    const app = await openUnit(alias);
    const retry = `id:${alias}-action`;
    await app.waitFor(retry);
    expect(app.texts()).toContain(message);
    expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Retry", disabled: false });
    await app.press(retry);
    await app.waitFor(`text:${title}`);
    expect(probeCount(app, "retry")).toBe(1);
    expect(probeCount(app, "settled")).toBe(1);
  }
});

test("tracker refresh calls its host; linked repository refresh avoids the write context", async () => {
  const trackerAlias = `${unit}-tracker-ready`;
  const tracker = await openUnit(trackerAlias);
  await tracker.waitFor(`id:${trackerAlias}-preview-refresh`);
  await tracker.press(`id:${trackerAlias}-preview-refresh`);
  await tracker.waitUntil(() => probeCount(tracker, "tracker-refresh-host") === 1);

  const repoAlias = `${unit}-repository`;
  const repo = await openUnit(repoAlias);
  await repo.waitFor(`id:${repoAlias}-preview-refresh`);
  await repo.press(`id:${repoAlias}-preview-refresh`);
  await repo.waitUntil(() => probeCount(repo, "repository-refresh") === 1);
  expect(probeCount(repo, "refresh:github:github.com:42")).toBe(1);

  const linkedAlias = `${unit}-repository-linked`;
  const linked = await openUnit(linkedAlias);
  await linked.waitFor(`id:${linkedAlias}-preview-refresh`);
  await linked.press(`id:${linkedAlias}-preview-refresh`);
  await linked.waitUntil(() => probeCount(linked, "repository-refresh") === 1);
  expect(probeCount(linked, "refresh:github:github.com:42")).toBe(0);
});
