import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/session-project-collection/react.dark.layout.json";
import reactLight from "../../units/session-project-collection/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:collection-${part}`;

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the host renderer receives the project and session and matches React in ${scheme}`, async () => {
    const app = await openUnit("session-project-collection", { colorScheme: scheme });
    for (const name of ["frame", "render-list", "project-fixture", "session-fixture-session"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === `collection-${name}`);
      expect(expected).toBeDefined();
      expect(app.count(id(name))).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(id(name))?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: `collection-${name}`, fill: app.viewStyle(id(name))?.backgroundColor ?? null }, {
        id: `collection-${name}`, fill: expected?.background,
      });
    }
    expect(app.texts()).toContain("Review the fixture");
  });
}

test("the collection mounts only after becoming visible and retains the renderer when hidden again", async () => {
  const app = await openUnit("session-project-collection");
  const mounts = probeCount(app, "mount");
  await app.press(id("state-hidden"));
  expect(app.count(id("render-list"))).toBe(0);
  expect(probeCount(app, "mount")).toBe(mounts);
  expect(probeCount(app, "unmount")).toBe(1);
  await app.press(id("state-visible"));
  expect(app.count(id("render-list"))).toBe(1);
  expect(probeCount(app, "mount")).toBe(mounts + 1);
  await app.press(id("state-retained"));
  expect(app.count(id("render-list"))).toBe(1);
  expect(probeCount(app, "mount")).toBe(mounts + 1);
});

test("the renderer receives the exact actions and the empty search slot", async () => {
  const app = await openUnit("session-project-collection");
  expect(app.accessibility(id("project-fixture"))).toMatchObject({ role: "button", name: "Fixture project", disabled: false });
  await app.press(id("project-fixture"));
  expect(probeCount(app, "toggle:fixture")).toBe(1);
  await app.press(id("state-search"));
  expect(app.texts()).toContain("No matching fixture sessions");
  expect(app.count(id("project-fixture"))).toBe(0);
  await app.press(id("state-empty"));
  expect(app.texts()).toContain("No fixture sessions");
  await app.press(id("state-rtl"));
  expect(app.layout(id("frame"))?.width).toBe(210);
});
