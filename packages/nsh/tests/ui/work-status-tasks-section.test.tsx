import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { taskFrames, workStatusTasksSectionStates } from "../../src/ui/work-status-tasks-section.states";
import interactions from "../../units/work-status-tasks-section/interactions.json";
import reactDark from "../../units/work-status-tasks-section/react.dark.layout.json";
import reactLight from "../../units/work-status-tasks-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import { expectReactTexts } from "../helpers/react-text";

const UNIT = "work-status-tasks-section";
const BASE = `${UNIT}-base`;

const ORDER = [
  "Review keyboard navigation",
  "Verify screen reader labels",
  "Write release notes",
  "Check compact layout",
  "Collect test results",
  "Read the design notes",
];

const selector = (id: string) => `id:${id}`;
const trigger = (id: string) => selector(`${id}-toggle`);
const row = (id: string, index: number) => selector(`${id}-row-${index}`);

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("WorkStatusTasksSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`expanded fixture matches React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, visibleRows } of taskFrames(undefined)) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-frame`)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(visibleRows > 0);
        expect(app.count(selector(id))).toBe(visibleRows > 0 ? 1 : 0);
        for (let index = 0; index < visibleRows; index++) {
          expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-row-${index}`)).toBe(true);
        }
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("shows the reference labels in their own rows", async () => {
    const app = await openUnit(UNIT);
    expect(reactLight.nodes.find((node: { testID: string }) => node.testID === `${BASE}-title`)?.text).toBe("Tasks");
    expectReactTexts(app, reactLight.nodes);
    for (const [index, label] of ORDER.entries()) expect(app.shows(`${row(BASE, index)} >> text:${label}`)).toBe(true);
  });

  test("orders tasks stably by status, omits cancelled tasks, and marks completed rows", async () => {
    const app = await openUnit(UNIT, {}, { state: BASE });
    expect(app.accessibility(trigger(BASE))).toMatchObject({
      role: "button", name: "Tasks", description: "2/6", expanded: true, disabled: false,
    });
    for (const [index, label] of ORDER.entries()) {
      const id = row(BASE, index);
      expect(app.shows(`${id} >> text:${label}`)).toBe(true);
      expect(app.spanStyle(`${id} >> text:${label}`).lineThrough).toBe(index >= 4);
      expect(app.accessibility(id)?.role).not.toBe("button");
      if (index > 0) expect(app.layout(id)?.y).toBeGreaterThan(app.layout(row(BASE, index - 1))!.y);
    }
    expect(app.texts()).not.toContain("Publish a draft build");
    expect(app.count(row(BASE, ORDER.length))).toBe(0);
  });

  test("reports presence as the selected session gains and loses tasks and on unmount", async () => {
    const app = await openUnit(UNIT, {}, { state: BASE });
    const present = `presence:${BASE}:tasks:true`;
    const absent = `presence:${BASE}:tasks:false`;
    expect(probeCount(app, present)).toBe(1);
    await app.host.send(`${UNIT}:clear`);
    expect(app.count(selector(BASE))).toBe(0);
    expect(probeCount(app, absent)).toBeGreaterThan(0);
    await app.host.send(`${UNIT}:restore`);
    expect(app.count(selector(BASE))).toBe(1);
    expect(probeCount(app, present)).toBe(2);
    const beforeUnmount = probeCount(app, absent);
    await app.host.send(`${UNIT}:unmount`);
    expect(app.count(selector(BASE))).toBe(0);
    expect(probeCount(app, absent)).toBe(beforeUnmount + 1);
  });

  test("empty, cancelled, unavailable and loading data leave no control to press", async () => {
    const app = await openUnit(UNIT);
    for (const { id, visibleRows } of taskFrames(undefined)) {
      if (visibleRows !== 0) continue;
      expect(app.accessibility(trigger(id))).toBe(null);
      expect(probeCount(app, `presence:${id}:tasks:false`)).toBe(1);
    }
  });

  test("the long list scrolls within 288 points and reaches its last task", async () => {
    const id = `${UNIT}-overflow`;
    const app = await openUnit(UNIT, {}, { state: id });
    const list = selector(`${id}-list`);
    expect(app.layout(list)?.height).toBe(288);
    expect(app.layout(row(id, 12))?.clipped).toBe(true);
    await app.scroll(list, 100);
    expect(app.layout(row(id, 12))?.clipped).toBe(false);
    expect(app.shows(`${row(id, 12)} >> text:Review item 13`)).toBe(true);
  });

  test("uses the Arabic catalog for the heading and keeps the summary in ASCII digits", async () => {
    const id = `${UNIT}-rtl`;
    const app = await openUnit(UNIT, {}, { state: id, locale: "ar" });
    await app.waitFor("text:المهام");
    expect(app.accessibility(trigger(id))).toMatchObject({
      role: "button", name: "المهام", description: "1/2", expanded: true,
    });
  });

  test("a touch hold shows the task label and leaves the disclosure expanded", async () => {
    const id = `${UNIT}-touch`;
    const app = await openUnit(UNIT, { platform: "ios", clock: {} }, { state: id });
    const popup = selector(`${id}-row-0-tooltip`);
    await app.dragAndHold(row(id, 0), { x: 0 }, { hold: 650 });
    await app.waitFor(popup);
    await app.drop();
    expect(app.shows(`${popup} >> text:Verify on a phone`)).toBe(true);
    expect(app.accessibility(trigger(id))?.expanded).toBe(true);
    expect(probeCount(app, `expand:${id}:false`)).toBe(0);
    await app.clock?.runFor(1800);
    expect(app.shows(popup)).toBe(false);
  });

  for (const { id, props, visibleRows } of workStatusTasksSectionStates) {
    if (props.expanded !== false) continue;
    test(`saved collapsed state: ${id}`, async () => {
      const app = await openUnit(UNIT, {}, { state: id });
      expect(app.accessibility(trigger(id))).toMatchObject({ role: "button", name: "Tasks", expanded: false });
      expect(app.count(selector(`${id}-list`))).toBe(0);
      expect(app.count(selector(`${id}-preview`))).toBe(visibleRows);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(UNIT, { clock: {} }, { state: from });
      const initial = app.accessibility(trigger(from))?.expanded;
      const rowTooltip = steps.find((step) => step.waitFor?.endsWith("-tooltip"))?.waitFor;
      await play(app, steps);

      if (rowTooltip) {
        const dismiss = steps.some((step) => "key" in step && step.key === "Escape");
        if (dismiss) await app.waitUntil(() => !app.shows(selector(rowTooltip)));
        // React's popup is plain text without a tooltip role.
        else expect(app.shows(`${selector(rowTooltip)} >> text:${from === BASE ? ORDER[0] : workStatusTasksSectionStates.find((state) => state.id === from)?.props.todos?.[0]?.content}`)).toBe(true);
        expect(app.shows(selector(rowTooltip))).toBe(!dismiss);
        expect(app.accessibility(trigger(from))?.expanded).toBe(initial);
        expect(probeCount(app, `expand:${from}:false`)).toBe(0);
        return;
      }

      const expanded = !initial;
      expect(app.accessibility(trigger(from))?.expanded).toBe(expanded);
      expect(app.count(selector(`${from}-list`))).toBe(expanded ? 1 : 0);
      expect(probeCount(app, `expand:${from}:${expanded}`)).toBe(1);
      expect(probeCount(app, `expand:${from}:${initial}`)).toBe(0);
      if (!expanded) {
        const active = from.endsWith("-touch") ? "Verify on a phone" : ORDER[0];
        expect(app.shows(`${selector(`${from}-preview`)} >> text:${active}`)).toBe(true);
        expect(app.count(row(from, 1))).toBe(0);
      }
    });
  }
});
