import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/context-window-layout/react.dark.layout.json";
import reactLight from "../../units/context-window-layout/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "context-window-layout";
const open = (state: string) => openUnit(unit, {}, { state });
const title = "id:context-window-title";

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the detached context center and window match React's bounds, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const testID of ["context-window", "context-window-center", "context-window-empty"]) {
      const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === testID);
      expect(node).toBeDefined();
      const actual = app.layout(`id:${testID}`);
      expect(actual).not.toBeNull();
      expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
      expect(actual?.width).toBe(node?.bounds.width);
    }
  });
}

test("opening a center tab hides the hint; opening a side tab does not", async () => {
  const empty = await open("base");
  expect(empty.count("id:context-window-header")).toBe(0);
  expect(empty.texts()).toContain("Open something from the rail, or drag a tab here");
  expect(probeCount(empty, "window-connected")).toBe(1);
  const center = await open("center-open");
  expect(center.count("id:context-window-empty")).toBe(0);
  const side = await open("side-open");
  expect(side.count("id:context-window-empty")).toBe(1);
});

test("the desktop title uses the followed session or directory and reserves the macOS chrome height", async () => {
  const latest = await open("mac-current");
  expect(latest.texts()).toContain("Prepare the release");
  expect(latest.layout("id:context-window-header")?.height).toBe(44);
  const older = await open("mac-old");
  expect(older.texts()).toContain("release-notes");
  expect(older.layout("id:context-window-header")?.height).toBe(56);
  const middle = await open("mac-intermediate");
  expect(middle.layout("id:context-window-header")?.height).toBe(48);
  const windows = await open("windows-path");
  expect(windows.texts()).toContain("checkout");
});

test("window button placement stays physical in left-to-right and right-to-left layouts", async () => {
  const left = await open("windows-left");
  const right = await open("windows-right");
  const rtl = await open("rtl");
  expect(left.layout(title)?.x ?? 0).toBeGreaterThan(right.layout(title)?.x ?? 0);
  expect(rtl.texts()).toContain("تحضير ملاحظات الإصدار");
  expect(rtl.layout(title)?.x ?? 0).toBeGreaterThan(right.layout(title)?.x ?? 0);
});

test("in the detached window a rail button's menu calls the bottom zone the center, as React's does", async () => {
  const app = await open("base");
  await app.rightClick("id:context-window-rail-surface-terminal");
  expect(app.accessibility("id:context-window-rail-surface-terminal-move-bottom")?.name).toBe("Move panel to the center");
});

test("the rail's named Return button calls the detached-window owner", async () => {
  const app = await open("base");
  const selector = "id:context-window-rail-window";
  const item = app.accessibility(selector);
  expect({ role: item?.role, label: item?.label }).toEqual({ role: "button", label: "Return the panel to the chat window" });
  await app.press(selector);
  expect(probeCount(app, "return-to-chat")).toBe(1);
});
