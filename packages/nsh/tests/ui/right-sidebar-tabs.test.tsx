import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { rawPlan } from "../../src/ui/right-sidebar-tabs.states";
import reactDark from "../../units/right-sidebar-tabs/react.dark.layout.json";
import reactLight from "../../units/right-sidebar-tabs/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "right-sidebar-tabs";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the project context has React's bounds and fill in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    await app.waitFor(`id:${unit}`);
    for (const id of [unit, `${unit}-frame`]) {
      const node = react.nodes.find((candidate: ReferenceNode) => candidate.testID === id);
      if (!node) throw new Error(`React did not draw ${id}`);
      const actual = app.layout(`id:${id}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node.bounds.height });
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
    }
  });
}

test("there is a project selection prompt when the session has no owner", async () => {
  const alias = `${unit}-no-project`;
  const app = await openUnit(alias);
  await app.waitFor("text:Select a project to add notes and todos.");
  expect(app.texts()).not.toContain(rawPlan);
});

test("a matching plan replaces the project context and shows an error when its source is absent", async () => {
  const app = await openUnit(`${unit}-plan`);
  await app.waitUntil(() => app.texts().includes(rawPlan));
  expect(app.texts()).not.toContain("Select a project to add notes and todos.");
  const failure = await openUnit(`${unit}-plan-error`, { width: 390 });
  await failure.waitFor("text:Could not load this plan");
});

test("the plan must match both session and directory", async () => {
  for (const reason of ["session", "directory"]) {
    const alias = `${unit}-plan-stale-${reason}`;
    const app = await openUnit(alias);
    await app.waitFor(`id:${alias}`);
    expect(app.texts()).not.toContain(rawPlan);
    expect(app.texts()).not.toContain("Could not load this plan");
  }
});

test("switching sessions resets the view and returning restores the matching plan", async () => {
  const alias = `${unit}-plan`;
  const app = await openUnit(alias);
  await app.waitUntil(() => app.texts().includes(rawPlan));
  await app.press(`id:${alias}-leave`);
  await app.waitUntil(() => !app.texts().includes(rawPlan));
  await app.press(`id:${alias}-return`);
  await app.waitUntil(() => app.texts().includes(rawPlan));
});
