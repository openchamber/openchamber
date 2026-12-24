import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/branch-pull-request-preview/react.dark.layout.json";
import reactLight from "../../units/branch-pull-request-preview/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:branch-pull-${part}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the preview frame and heading match React in ${scheme}`, async () => {
    const app = await openUnit("branch-pull-request-preview", { colorScheme: scheme });
    for (const name of ["frame", "preview-title"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === `branch-pull-${name}`);
      expect(expected).toBeDefined();
      expect(app.count(id(name))).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(id(name))?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: `branch-pull-${name}`, fill: app.viewStyle(id(name))?.backgroundColor ?? null }, {
        id: `branch-pull-${name}`, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("Keep the preview in sync");
    expect(app.texts()).toContain("Patchset 2, latest");
    expect(app.texts()).toContain("Proposal for the branch preview.");
  });
}

test("checks use the preview's repository binding and can be dismissed", async () => {
  const app = await openUnit("branch-pull-request-preview");
  expect(app.accessibility(id("preview-checks"))?.role).toBe("button");
  await app.press(id("preview-checks"));
  await app.waitFor(id("checks-dialog"));
  expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: "Checks for #42" });
  expect(probeCount(app, "checks:fixture-ready:42")).toBe(1);
  await app.keyboard.press("escape");
  await app.waitUntil(() => app.count(id("checks-dialog")) === 0);
});

test("a supplied stack fills missing detail, but never overrides an explicit null stack", async () => {
  const app = await openUnit("branch-pull-request-preview");
  expect(app.texts()).toContain("Prepare the branch");
  await app.press("id:branch-state-no-stack");
  expect(app.texts()).not.toContain("Prepare the branch");
  await app.press("id:branch-state-rtl");
  expect(app.layout(id("frame"))?.width).toBe(315);
  expect(app.texts()).toContain("Перегляд змін із дуже довгою назвою у вузькій панелі");
});
