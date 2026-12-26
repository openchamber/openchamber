import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/window-layout/react.dark.layout.json";
import reactLight from "../../units/window-layout/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the mounted workspace matches React in ${scheme}`, async () => {
    const app = await openUnit("window-layout", { colorScheme: scheme });
    const react = reference.nodes.find((node: { testID: string | null }) => node.testID === "main-layout");
    const native = app.layout("id:main-layout");
    if (!react || !native) throw new Error("Expected the workspace layout in both fixtures");
    expect(native.width).toBe(react.bounds.width);
    expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
    expectReactBox({ id: "main-layout", fill: app.viewStyle("id:main-layout")?.backgroundColor ?? null }, {
      id: "main-layout", fill: react.background,
    });
  });
}

test("a main window mounts the main layout and subscribes once to tracker requests", async () => {
  const app = await openUnit("window-layout");
  expect(app.shows("id:main-layout")).toBe(true);
  expect(app.shows("id:context-layout")).toBe(false);
  expect(probeCount(app, "subscribe-tracker")).toBe(1);
});

test("a context window mounts only its context layout and skips main-window tracker effects", async () => {
  const app = await openUnit("window-layout-context");
  expect(app.shows("id:context-layout")).toBe(true);
  expect(app.shows("id:main-layout")).toBe(false);
  expect(probeCount(app, "subscribe-tracker")).toBe(0);
  expect(app.texts()).toContain("Open something from the rail, or drag a tab here");
});

test("the narrow right-to-left window keeps the context role and uses translated content", async () => {
  const app = await openUnit("window-layout-context-narrow-rtl");
  expect(app.shows("id:context-layout")).toBe(true);
  expect(app.shows("id:main-layout")).toBe(false);
  await app.waitUntil(() => app.texts().includes("افتح عنصرًا من الشريط، أو اسحب علامة تبويب إلى هنا"));
});
