import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionMenuSlotsStates } from "../../src/ui/session-menu-slots.states";
import interactions from "../../units/session-menu-slots/interactions.json";
import reactDark from "../../units/session-menu-slots/react.dark.layout.json";
import reactLight from "../../units/session-menu-slots/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type LayoutNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

const selector = (id: string) => `id:${id}`;
const keys = new Map([
  ["Tab", "tab"], ["Enter", "enter"], ["ArrowDown", "down"], ["ArrowRight", "right"], ["Escape", "escape"], ["Shift+F10", "shift+f10"], ["Control+n", "ctrl+n"],
]);

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the React frames, menu items, separators and texts match in ${colorScheme}`, async () => {
    const app = await openUnit("session-menu-slots", { colorScheme });
    const nodes: LayoutNode[] = reference.nodes;
    await app.waitFor("id:session-menu-slots-narrow-uk-rename");
    for (const state of sessionMenuSlotsStates) {
      const expected = [
        state.id,
        `${state.id}-trigger`,
        ...(state.open ? ["rename", "copy", "separator", "sub"].map((part) => `${state.id}-${part}`) : []),
        ...(state.subOpen ? ["inner", "inner-next"].map((part) => `${state.id}-${part}`) : []),
      ];
      for (const id of expected) {
        const node = nodes.find((entry) => entry.testID === id);
        expect(node).toBeDefined();
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, height: node?.bounds.height, fill: node?.background,
        });
      }
    }
    const texts = app.texts();
    expect(texts).toContain("Відкрити у вікні Mini Chat");
    expect(texts).toContain("Move to folder");
    for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
  });
}

function expectItem(app: App, id: string, name: string, disabled = false) {
  const item = app.accessibility(selector(id));
  expect({ role: item?.role, name: item?.name, disabled: item?.disabled }).toEqual({ role: "menuitem", name, disabled });
}

for (const { id, from, steps } of interactions) {
  test(id, async () => {
    const app = await openUnit("session-menu-slots", {}, { state: from });
    const part = (name: string) => selector(`${from}-${name}`);
    const calls = (name: string) => probeCount(app, `${from}-${name}`);
    for (const step of steps) {
      if (step.press) await app.press(selector(step.press));
      if (step.hover) await app.hover(selector(step.hover));
      if (step.waitFor) await app.waitFor(selector(step.waitFor));
      if (step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
    }
    if (id.endsWith("pointer-selection")) {
      expect(calls("opened")).toBe(1);
      expect(calls("copy")).toBe(1);
      expect(calls("closed")).toBe(0);
      expectItem(app, `${from}-rename`, "Rename");
      expectItem(app, `${from}-copy`, "Copy session ID");
      expectItem(app, `${from}-sub`, "Move to folder");
      expect(app.accessibility(part("trigger"))?.role).toBe("button");
      expect(app.accessibility(part("trigger"))?.name).toBe("Session menu");
      await app.press(part("rename"));
      expect(calls("rename")).toBe(1);
      await app.waitFor(part("copy"), { state: "gone" });
      expect(calls("closed")).toBe(1);
    } else if (id.endsWith("keyboard-submenu")) {
      expect(calls("sub-opened")).toBe(1);
      expect(calls("inner")).toBe(1);
      expect(calls("inner-next")).toBe(0);
      expect(calls("rename")).toBe(0);
      await app.waitFor(part("rename"), { state: "gone" });
    } else if (id.endsWith("escape")) {
      await app.waitFor(part("inner"), { state: "gone" });
      expect(calls("sub-closed")).toBe(1);
      expect(app.shows(part("rename"))).toBe(true);
      expect(calls("inner")).toBe(0);
      expect(app.viewStyle(part("sub"))?.backgroundColor).not.toBe(null);
      await app.keyboard.press("escape");
      await app.waitFor(part("rename"), { state: "gone" });
      expect(calls("closed")).toBe(1);
      await app.keyboard.press("enter");
      await app.waitFor(part("rename"));
    } else if (id.endsWith("hover-selection")) {
      expect(calls("opened")).toBe(1);
      expect(calls("sub-opened")).toBe(1);
      expect(calls("inner")).toBe(1);
      expect(calls("inner-next")).toBe(0);
      await app.waitFor(part("rename"), { state: "gone" });
    } else {
      expectItem(app, `${from}-copy`, "Copy session ID", true);
      expectItem(app, `${from}-sub`, "Move to folder", true);
      await app.press(part("copy")).catch(() => undefined);
      await app.press(part("sub")).catch(() => undefined);
      expect(calls("copy")).toBe(0);
      expect(calls("sub-opened")).toBe(0);
      expect(app.shows(part("inner"))).toBe(false);
      expect(app.shows(part("rename"))).toBe(true);
    }
  });
}

test("open submenu items have their own accessible names", async () => {
  const state = "session-menu-slots-dropdown-sub-open";
  const app = await openUnit("session-menu-slots", {}, { state });
  await app.waitFor(selector(`${state}-inner`));
  expectItem(app, `${state}-inner`, "Main worktree");
  expectItem(app, `${state}-inner-next`, "Current worktree");
  expect(app.accessibility(selector(`${state}-sub`))?.expanded).toBe(true);
});
