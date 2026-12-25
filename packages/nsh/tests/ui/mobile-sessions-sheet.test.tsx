import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/mobile-sessions-sheet/react.dark.layout.json";
import reactLight from "../../units/mobile-sessions-sheet/react.light.layout.json";
import { mobileSessionsStates } from "../../src/ui/mobile-sessions-sheet.states";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:mobile-sessions-${part}`;
const state = (name: string) => `id:sheet-state-${name}`;

for (const [theme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the sidebar header and new chat button match React in ${theme}`, async () => {
    const app = await openUnit("mobile-sessions-sheet", { colorScheme: theme });
    for (const name of ["sidebar", "header", "new-chat"]) {
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === `mobile-sessions-${name}`);
      expect(expected).toBeDefined();
      expect(app.count(id(name))).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(id(name))?.height }, { id: expected?.testID, height: expected?.bounds.height });
      expectReactBox({ id: `mobile-sessions-${name}`, fill: app.viewStyle(id(name))?.backgroundColor ?? null }, {
        id: `mobile-sessions-${name}`, fill: expected?.background,
      });
    }
  });
}

test("the sidebar toggles its search and the drawer starts with search visible", async () => {
  const app = await openUnit("mobile-sessions-sheet");
  expect(app.count(id("search-input"))).toBe(0);
  await app.press(id("toggle-search"));
  expect(app.count(id("search-input"))).toBe(1);
  await app.type(id("search-input"), "alpha");
  expect(app.value(id("search-input"))).toBe("alpha");
  await app.press(id("toggle-search"));
  expect(app.count(id("search-input"))).toBe(0);
  await app.press(state("drawer"));
  await app.waitFor(id("drawer"));
  expect(app.accessibility(id("drawer"))?.role).toBe("dialog");
  expect(app.value(id("search-input"))).toBe("");
  await app.press(id("more"));
  await app.press(id("source-board"));
  expect(probeCount(app, "source-board")).toBe(1);
  await app.keyboard.press("escape");
  expect(probeCount(app, "open:false")).toBe(1);
});

test("Escape closes the drawer while the pointer shows a button's hint", async () => {
  const app = await openUnit("mobile-sessions-sheet");
  await app.press(state("drawer"));
  await app.waitFor(id("drawer"));
  const before = app.texts().length;
  await app.hover(id("settings"));
  await app.waitUntil(() => app.texts().length > before);
  await app.keyboard.press("escape");
  expect(probeCount(app, "open:false")).toBe(1);
});

test("manual reordering is keyboard-operated and submits the source project indexes", async () => {
  const app = await openUnit("mobile-sessions-sheet", { platform: "linux" });
  await app.press(id("display"));
  expect(app.accessibility(id("mark-read"))?.disabled).toBe(true);
  await app.press(id("reorder"));
  expect(app.count(id("order"))).toBe(1);
  const handle = id("drag-fixture-a");
  expect(app.accessibility(handle)?.role).toBe("button");
  const tabStopsBeforeHandle = [...mobileSessionsStates, "done"];
  for (const _ of tabStopsBeforeHandle) await app.keyboard.press("tab");
  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(app.accessibility(handle)?.pressed).toBe("true");
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("enter");
  expect(probeCount(app, "reorder:0:1")).toBe(1);
  await app.press(id("done"));
  expect(app.count(id("order"))).toBe(0);
  await app.press(state("time"));
  await app.press(id("display"));
  expect(app.count(id("reorder"))).toBe(0);
  expect(app.count(id("sort-manual"))).toBe(0);
});

test("the empty state hides display controls and the footer invokes its own actions", async () => {
  const app = await openUnit("mobile-sessions-sheet");
  await app.press(state("empty"));
  expect(app.count(id("empty"))).toBe(1);
  expect(app.count(id("display"))).toBe(0);
  await app.press(state("footer"));
  await app.press(id("settings"));
  await app.press(id("update"));
  await app.press(id("instances"));
  for (const action of ["settings", "update", "instances"]) expect(probeCount(app, action)).toBe(1);
  await app.press(state("no-updates"));
  expect(app.count(id("update"))).toBe(0);
  expect(app.count(id("instances"))).toBe(0);
  await app.press(id("new-chat"));
  expect(probeCount(app, "new-chat")).toBe(1);
  expect(probeCount(app, "open:false")).toBe(1);
});

const openOrder = async () => {
  const app = await openUnit("mobile-sessions-sheet", { platform: "linux" });
  await app.press(id("display"));
  await app.press(id("reorder"));
  return app;
};

test("a tap on a reorder handle does nothing", async () => {
  const app = await openOrder();
  const handle = id("drag-fixture-a");
  const resting = app.accessibility(handle)?.pressed;
  await app.drag(handle, { x: 0, y: 0 });
  expect(app.accessibility(handle)?.pressed).toBe(resting);
  expect(resting).not.toBe("true");
  await app.drag(id("drag-fixture-b"), { x: 0, y: 0 });
  expect(app.accessibility(id("drag-fixture-b"))?.pressed).not.toBe("true");
  expect(probeCount(app, "reorder:0:1")).toBe(0);
});

test("Space picks a project up and drops it, and Escape puts it back", async () => {
  const app = await openOrder();
  const handle = id("drag-fixture-a");
  for (const _ of [...mobileSessionsStates, "done", "handle"]) await app.keyboard.press("tab");
  await app.keyboard.press("space");
  expect(app.accessibility(handle)?.pressed).toBe("true");
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("escape");
  expect(app.accessibility(handle)?.pressed).not.toBe("true");
  expect(probeCount(app, "reorder:0:1")).toBe(0);
  await app.keyboard.press("space");
  await app.keyboard.press("arrowdown");
  await app.keyboard.press("space");
  expect(app.accessibility(handle)?.pressed).not.toBe("true");
  expect(probeCount(app, "reorder:0:1")).toBe(1);
});

test("dragging a reorder handle moves its project", async () => {
  const app = await openOrder();
  await app.drag(id("drag-fixture-a"), { x: 0, y: 56 });
  expect(probeCount(app, "reorder:0:1")).toBe(1);
  expect(app.accessibility(id("drag-fixture-a"))?.pressed).not.toBe("true");
});
