import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { planTodosErrorID, planTodosFixtureError, planTodosFixtureTitle, planTodosStates } from "../../src/ui/plan-todos.states";
import interactions from "../../units/plan-todos/interactions.json";
import reactDark from "../../units/plan-todos/react.dark.layout.json";
import reactLight from "../../units/plan-todos/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const BASE = "plan-todos-open";
const TRIGGER = `id:${BASE}-trigger`;
const LIST = `id:${BASE}-list`;
const TITLE = `id:${BASE}-title >> text:${planTodosFixtureTitle}`;
const REVIEW = `${BASE}-row-review`;
const DRAFT = `${BASE}-row-draft`;
const PUBLISH = `${BASE}-row-publish`;
const WAITING = "Чекає на: Оновити API, Зібрати ресурси";

type Reference = {
  nodes: {
    testID: string;
    bounds: { height: number };
    background: string | null;
    color: string;
    text: string | null;
    states?: { hover?: { color: string; background: string | null } };
  }[];
};

const LONG_ROW = "plan-todos-narrow-row-long";
const AROUND_LONG_TEXT = ["plan-todos-narrow-frame", "plan-todos-narrow", "plan-todos-narrow-list", LONG_ROW];

const references = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", Reference>;

function expectSave(app: App, stateId: string, todoId: string, completed: boolean, next: [string, boolean][]) {
  const project = { id: stateId, path: `/fixtures/${stateId}` };
  expect(probeCount(app, `${stateId}:save`)).toBe(1);
  expect(probeCount(app, JSON.stringify({ project, next, change: { kind: "complete", id: todoId, completed } }))).toBe(1);
}

function expectCompletedReview(app: App) {
  expect(app.accessibility(`id:${REVIEW}-check`)).toMatchObject({ checked: "true", name: 'Позначити "Перевірити зміни" як незавершене' });
  expect(app.shows(`id:${REVIEW}-lock`)).toBe(false);
  expect(app.spanStyle(`id:${REVIEW}-text >> text:Перевірити зміни`).lineThrough).toBe(true);
  expect(app.accessibility(TRIGGER)?.name).toBe(`${planTodosFixtureTitle} 2/3`);
  expectSave(app, BASE, "review", true, [["draft", true], ["api", false], ["assets", false], ["publish", false], ["review", true]]);
}

describe("PlanTodos", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every state has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit("plan-todos", { colorScheme: scheme });
      await app.waitFor(TRIGGER);
      const dump: Reference = references[scheme];
      const reference = new Map(dump.nodes.map((node) => [node.testID, node]));
      const texts = app.texts();
      const longText = expectReactHeightAroundLines(app, dump.nodes, `${LONG_ROW}-text`, { lines: [20.25] });
      for (const { id, todos, planId, defaultOpen } of planTodosStates) {
        const frame = `${id}-frame`;
        const linked = todos?.filter((todo) => todo.planId === planId) ?? [];
        const visible = linked.length > 0;
        expect(reference.has(frame)).toBe(true);
        expect(reference.has(id)).toBe(visible);
        expect(app.count(`id:${id}`)).toBe(visible ? 1 : 0);
        const shown = visible && defaultOpen !== false;
        expect(reference.has(`${id}-list`)).toBe(shown);
        expect(app.shows(`id:${id}-list`)).toBe(shown);
        const required = [
          frame,
          ...(visible ? [id, `${id}-trigger`, `${id}-title`, `${id}-progress`] : []),
          ...(shown ? [`${id}-list`, ...linked.flatMap((todo) => [
            `${id}-row-${todo.id}`, `${id}-row-${todo.id}-text`, `${id}-row-${todo.id}-check`,
          ])] : []),
        ];
        for (const part of required) {
          const node = reference.get(part);
          if (!node) throw new Error(`React did not draw ${part}`);
          expect({ part, listed: app.count(`id:${part}`) }).toEqual({ part, listed: node.bounds.height === 0 ? 0 : 1 });
        }
        for (const [part, node] of reference) {
          if (part !== id && !part.startsWith(`${id}-`)) continue;
          const selector = `id:${part}`;
          if (AROUND_LONG_TEXT.includes(part)) expectReactHeightAroundLines(app, dump.nodes, part, { inside: [longText] });
          else if (part !== `${LONG_ROW}-text`) expectReactBox({ id: part, height: app.layout(selector)?.height }, { id: part, height: node.bounds.height });
          expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: node.background });
          if (!node.text) continue;
          if (part.endsWith("-lock")) expect(app.accessibility(selector)?.name).toBe(node.text);
          else expect(texts).toContain(node.text);
        }
      }
    });
  }

  test("names every control, keeps waiting todos actionable, and mirrors the list in RTL", async () => {
    const app = await openUnit("plan-todos");
    await app.waitFor(TRIGGER);
    for (const { id, todos, planId, defaultOpen } of planTodosStates) {
      const linked = todos?.filter((todo) => todo.planId === planId) ?? [];
      if (linked.length === 0) continue;
      const done = linked.filter((todo) => todo.completed).length;
      expect(app.accessibility(`id:${id}-trigger`)).toMatchObject({
        role: "button", name: `${planTodosFixtureTitle} ${done}/${linked.length}`, expanded: defaultOpen !== false, disabled: false,
      });
      if (defaultOpen === false) continue;
      expect(app.accessibility(`id:${id}-list`)?.role).toBe("list");
      for (const todo of linked) {
        const text = id === "plan-todos-rtl" ? `\u2068${todo.text}\u2069` : todo.text;
        expect(app.accessibility(`id:${id}-row-${todo.id}-check`)).toMatchObject({
          role: "checkbox",
          name: `Позначити "${text}" як ${todo.completed ? "незавершене" : "завершене"}`,
          checked: String(todo.completed),
          disabled: false,
        });
      }
    }
    expect(app.accessibility(`id:${REVIEW}-lock`)?.name).toBe(WAITING);
    expect(app.shows(`id:${DRAFT}-lock`)).toBe(false);
    expect(app.shows(`id:${PUBLISH}-lock`)).toBe(false);
    expect(app.shows(`id:${BASE}-row-api`)).toBe(false);
    const rtl = "id:plan-todos-rtl-row-verify";
    expect(app.layout(`${rtl}-check`)?.x ?? -1).toBeGreaterThan(app.layout(`${rtl}-lock`)?.x ?? Infinity);
  });

  test("scrolls the capped list without moving the disclosure", async () => {
    const app = await openUnit("plan-todos");
    const list = "id:plan-todos-overflow-list";
    const row = "id:plan-todos-overflow-row-step-7";
    const trigger = "id:plan-todos-overflow-trigger";
    await app.waitFor(list);
    expect(app.layout(list)?.height).toBe(192);
    const before = app.layout(row)?.y ?? -1;
    const triggerY = app.layout(trigger)?.y;
    await app.scroll(list, 32);
    await app.waitUntil(() => (app.layout(row)?.y ?? Infinity) < before);
    expect(app.layout(trigger)?.y).toBe(triggerY);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("plan-todos", { clock: {} });
      await app.waitFor(TRIGGER);
      const titleColor = app.spanStyle(TITLE).color;
      const checkboxFill = app.viewStyle(`id:${REVIEW}-check`)?.backgroundColor ?? null;

      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("key" in step && step.key === "Tab") await app.keyboard.press("tab");
        else if ("key" in step && step.key === "Space") await app.keyboard.press("space");
        else if ("key" in step && step.key === "Enter") {
          if (id === "plan-todos-keyboard-disclosure") expect(app.viewStyle(TRIGGER)?.backgroundColor).toBeTruthy();
          else expect(app.viewStyle(`id:${REVIEW}-check`)?.backgroundColor ?? null).not.toBe(checkboxFill);
          await app.keyboard.press("return");
          if (id === "plan-todos-keyboard-disclosure") {
            expect(app.accessibility(TRIGGER)?.expanded).toBe(false);
            expect(app.shows(LIST)).toBe(false);
          } else {
            expect(app.accessibility(`id:${REVIEW}-check`)?.checked).toBe("false");
            expect(probeCount(app, `${BASE}:save`)).toBe(0);
          }
        }
      }
      switch (id) {
        case "plan-todos-click-collapse":
          expect(app.accessibility(TRIGGER)?.expanded).toBe(false);
          expect(app.shows(LIST)).toBe(false);
          expect(probeCount(app, `${BASE}:save`)).toBe(0);
          break;
        case "plan-todos-keyboard-disclosure":
          expect(app.accessibility(TRIGGER)?.expanded).toBe(true);
          expect(probeCount(app, `${BASE}:save`)).toBe(0);
          break;
        case "plan-todos-click-expand":
          expect(app.accessibility("id:plan-todos-collapsed-trigger")?.expanded).toBe(true);
          expect(probeCount(app, "plan-todos-collapsed:save")).toBe(0);
          break;
        case "plan-todos-complete":
        case "plan-todos-keyboard-checkbox":
          expectCompletedReview(app);
          break;
        case "plan-todos-reopen":
          expect(app.accessibility(`id:${DRAFT}-check`)?.checked).toBe("false");
          expect(app.spanStyle(`id:${DRAFT}-text >> text:Підготувати чернетку`).lineThrough).toBe(false);
          expect(app.accessibility(`id:${PUBLISH}-lock`)?.name).toBe("Чекає на: Підготувати чернетку");
          expect(app.accessibility(TRIGGER)?.name).toBe(`${planTodosFixtureTitle} 0/3`);
          expectSave(app, BASE, "draft", false, [["review", false], ["api", false], ["assets", false], ["publish", false], ["draft", false]]);
          break;
        case "plan-todos-rollback":
          expect(app.texts()).toContain(planTodosFixtureError);
          expect(app.count(`id:${planTodosErrorID}`)).toBe(1);
          expect(app.accessibility("id:plan-todos-save-fails-row-test-check")?.checked).toBe("false");
          expect(app.accessibility("id:plan-todos-save-fails-trigger")?.name).toBe(`${planTodosFixtureTitle} 0/1`);
          expectSave(app, "plan-todos-save-fails", "test", true, [["test", true]]);
          break;
        case "plan-todos-hover-trigger": {
          const dump: Reference = references.light;
          const expected = dump.nodes.find((node) => node.testID === `${BASE}-trigger`);
          expect(app.spanStyle(TITLE).color).toBe(expected?.states?.hover?.color);
          expect(app.spanStyle(TITLE).color).not.toBe(titleColor);
          break;
        }
        case "plan-todos-hover-checkbox": {
          const dump: Reference = references.light;
          const expected = dump.nodes.find((node) => node.testID === `${REVIEW}-check`);
          const fill = app.viewStyle(`id:${REVIEW}-check`)?.backgroundColor ?? null;
          expectReactBox({ id: `${REVIEW}-check`, hover: fill }, { id: `${REVIEW}-check`, hover: expected?.states?.hover?.background });
          expect(fill).not.toBe(checkboxFill);
          break;
        }
        case "plan-todos-hover-dependency":
          await app.waitFor(`id:${REVIEW}-hint`);
          expect(app.texts()).toContain(WAITING);
          await app.hover(TRIGGER);
          await app.waitUntil(() => !app.shows(`id:${REVIEW}-hint`));
          expect(app.accessibility(`id:${REVIEW}-lock`)?.name).toBe(WAITING);
          break;
      }
    });
  }
});
