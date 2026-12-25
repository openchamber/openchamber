import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sectionFixtureRowHeight, sortableSidebarSectionStates } from "../../src/ui/sortable-sidebar-section.states";
import interactions from "../../units/sortable-sidebar-section/interactions.json";
import reactDark from "../../units/sortable-sidebar-section/react.dark.layout.json";
import reactLight from "../../units/sortable-sidebar-section/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "sortable-sidebar-section";
const base = `${unit}-base`;
const chats = `${base}-chats`;
const pinned = `${base}-pinned`;
const disabled = `${unit}-disabled-chats`;
const preview = `${base}-preview`;
const fromChats = "start:section-drag:chats:sections:activity:chats:header";
const moveChats = "reorder:section-drag:chats:pinned";
const id = (name: string) => `id:${name}`;

async function play(app: App, name: string) {
  const interaction = interactions.find((item) => item.id === `${unit}-${name}`);
  if (!interaction) throw new Error(`Missing interaction ${name}`);
  for (const step of interaction.steps) {
    if ("key" in step && step.key) {
      await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key === "ArrowUp" ? "up" : step.key.toLowerCase());
    }
    if ("hover" in step) await app.hover(id(step.hover));
    if ("press" in step) await app.press(id(step.press));
    if ("waitFor" in step && step.waitFor) await app.waitFor(id(step.waitFor));
  }
}

function above(app: App, first: string, second: string) {
  const a = app.layout(id(first));
  const b = app.layout(id(second));
  if (!a || !b) throw new Error("Both sortable rows must be present");
  expect(a.y).toBeLessThan(b.y);
}

describe("SortableSidebarSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every frame, row and child control has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(id(`${unit}-rtl-projects`));
      for (const frame of sortableSidebarSectionStates) {
        const ids = [frame.id, ...frame.rows.flatMap((row) => {
          const rowId = `${frame.id}-${row.sectionId}`;
          return row.action ? [rowId, `${rowId}-action`] : [rowId];
        })];
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string }) => node.testID === testID);
          if (!expected) throw new Error(`Missing React reference for ${testID}`);
          expectReactBox({
            testID, height: app.layout(id(testID))?.height, fill: app.viewStyle(id(testID))?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts, including the long title and the Arabic title", async () => {
    const app = await openUnit(unit);
    await app.waitFor(id(`${unit}-rtl-projects`));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain("المشاريع");
    expect(texts).toContain("Release readiness and compatibility across all shipping platforms");
  });

  test("sort handles are named buttons, and disabling sort leaves the child's own button enabled", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(id(chats))).toMatchObject({ role: "button", name: "Chats section", disabled: false });
    expect(app.accessibility(id(pinned))).toMatchObject({ role: "button", name: "Pinned section", disabled: false });
    for (const row of [disabled, `${unit}-disabled-pinned`]) {
      expect(app.count(id(row))).toBe(1);
      expect(app.accessibility(id(row))?.role ?? null).toBeNull();
    }
    expect(app.accessibility(id(`${unit}-narrow-release`))).toMatchObject({
      role: "button", name: "Release readiness and compatibility across all shipping platforms section", disabled: false,
    });
    await app.waitFor(id(`${unit}-rtl-projects`));
    const rtl = app.accessibility(id(`${unit}-rtl-projects`));
    expect(rtl?.role).toBe("button");
    expect(rtl?.name).toBe("قسم \u2068المشاريع\u2069");
    for (const row of [chats, disabled]) {
      expect(app.accessibility(id(`${row}-action`))).toMatchObject({
        role: "button", name: "Collapse Chats", disabled: false, expanded: true,
      });
    }
  });

  test("hover leaves the fill alone; tabbing gives the handle a keyboard focus fill", async () => {
    const app = await openUnit(unit);
    await play(app, "hover");
    expect(app.viewStyle(id(chats))?.backgroundColor ?? null).toBeNull();
    await play(app, "keyboard-focus");
    expect(app.viewStyle(id(chats))?.backgroundColor).toBeTruthy();
    expect(app.count(id(preview))).toBe(0);
  });

  test("Space lifts only the focused row and reports the section and its source row", async () => {
    const app = await openUnit(unit);
    await play(app, "lifted");
    expect(probeCount(app, `${fromChats}:keyboard`)).toBe(1);
    expect(app.viewStyle(id(chats))?.opacity).toBe(0);
    expect(app.accessibility(id(chats))?.pressed).toBe("true");
    expect(app.viewStyle(id(pinned))?.opacity).toBe(1);
    expect(probeCount(app, moveChats)).toBe(0);
  });

  test("ArrowDown moves the preview before committing the order", async () => {
    const app = await openUnit(unit);
    await play(app, "moved");
    const origin = app.layout(id(base))?.y;
    const y = app.layout(id(preview))?.y;
    if (origin === undefined) throw new Error("Missing sortable frame");
    expect(y).toBe(origin + sectionFixtureRowHeight);
    expect(probeCount(app, moveChats)).toBe(0);
  });

  test("Enter drops once and leaves the moved row focused for another lift", async () => {
    const app = await openUnit(unit);
    await play(app, "reordered");
    expect(probeCount(app, moveChats)).toBe(1);
    expect(app.count(id(preview))).toBe(0);
    above(app, pinned, chats);
    await app.keyboard.press("space");
    await app.waitFor(id(preview));
    expect(probeCount(app, `${fromChats}:keyboard`)).toBe(2);
    await app.keyboard.press("space");
    expect(probeCount(app, moveChats)).toBe(1);
  });

  test("Escape cancels the move and the original order remains", async () => {
    const app = await openUnit(unit);
    await play(app, "cancelled");
    expect(probeCount(app, "cancel:section-drag:chats")).toBe(1);
    expect(probeCount(app, moveChats)).toBe(0);
    expect(app.count(id(preview))).toBe(0);
    above(app, chats, pinned);
  });

  test("Tab drops without advancing the focus", async () => {
    const tab = await openUnit(unit);
    await play(tab, "tab-drop");
    expect(probeCount(tab, "reorder:section-drag:pinned:chats")).toBe(1);
    above(tab, pinned, chats);
    await tab.keyboard.press("enter");
    await tab.waitFor(id(preview));
    expect(probeCount(tab, "start:section-drag:pinned:sections:activity:pinned:header:keyboard")).toBe(2);
  });

  for (const [scenario, row] of [
    ["child-pressed", chats], ["child-keyboard", chats], ["disabled-child-pressed", disabled],
  ] as const) {
    test(`${scenario} toggles only the nested button, once`, async () => {
      const app = await openUnit(unit);
      await play(app, scenario);
      expect(probeCount(app, `press:${row}-action`)).toBe(1);
      expect(app.accessibility(id(`${row}-action`))).toMatchObject({ name: "Expand Chats", expanded: false });
      expect(probeCount(app, `${fromChats}:keyboard`)).toBe(0);
      expect(probeCount(app, `${fromChats}:pointer`)).toBe(0);
    });
  }

  test("disabled handles neither lift on a key nor start a pointer drag", async () => {
    const app = await openUnit(unit);
    await play(app, "disabled-keyboard");
    expect(app.viewStyle(id(disabled))?.backgroundColor ?? null).toBeNull();
    expect(probeCount(app, `press:${disabled}-action`)).toBe(2);
    await app.drag(id(disabled), { y: 34 });
    expect(probeCount(app, `${fromChats}:keyboard`)).toBe(0);
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(0);
    expect(probeCount(app, moveChats)).toBe(0);
    expect(app.count(id(`${unit}-disabled-preview`))).toBe(0);
    above(app, disabled, `${unit}-disabled-pinned`);
  });

  test("a mouse drag must exceed four points and drops at the next section once", async () => {
    const app = await openUnit(unit);
    await app.drag(id(chats), { y: 4 });
    await app.drag(id(`${chats}-action`), { y: 34 });
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(0);
    await app.drag(id(chats), { y: 34 });
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(1);
    expect(probeCount(app, moveChats)).toBe(1);
    above(app, pinned, chats);
  });

  test("holding a finger on the row's own button does not lift the row", async () => {
    const app = await openUnit(unit);
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [{ type: "down", target: id(`${chats}-action`) }, { type: "pause", duration: 400 }] }]);
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(0);
    expect(app.count(id(preview))).toBe(0);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
  });

  test("touch movement before the hold cancels lift; holding still lifts and cancellation restores the row", async () => {
    const app = await openUnit(unit);
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [
      { type: "down", target: id(chats), position: { x: 40, y: 10 } },
      { type: "move", position: { x: 40, y: 25 } },
      { type: "pause", duration: 220 }, { type: "up" },
    ] }]);
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(0);
    await app.touch([{ id: 2, actions: [{ type: "down", target: id(chats), position: { x: 40, y: 10 } }] }]);
    await app.waitFor(id(preview));
    expect(probeCount(app, `${fromChats}:pointer`)).toBe(1);
    await app.touch([{ id: 3, actions: [{ type: "down", target: id(`${chats}-action`) }, { type: "up" }] }]);
    expect(app.count(id(preview))).toBe(1);
    await app.touch([{ id: 2, actions: [{ type: "move", position: { x: 40, y: 44 } }, { type: "cancel" }] }]);
    expect(probeCount(app, "cancel:section-drag:chats")).toBe(1);
    expect(probeCount(app, moveChats)).toBe(0);
    expect(app.count(id(preview))).toBe(0);
    above(app, chats, pinned);
  });
});
