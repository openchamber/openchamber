import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { thinkingPillStates } from "../../src/ui/thinking-pill.states";
import interactions from "../../units/thinking-pill/interactions.json";
import reactDark from "../../units/thinking-pill/react.dark.layout.json";
import reactLight from "../../units/thinking-pill/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  color: string;
  text: string | null;
  states: { hover: { background: string | null } };
};

const references: ReadonlyArray<readonly ["light" | "dark", { nodes: ReferenceNode[] }]> =
  [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]];
const referenceNode = (nodes: ReferenceNode[], id: string) => nodes.find((node) => node.testID === id);
const openId = "thinking-pill-open";
const defaultId = "thinking-pill-default";
const selectedId = "thinking-pill-selected";
const disabledId = "thinking-pill-disabled";
const translatedDefault = "Défaut";
const selector = (id: string) => `id:${id}`;
const fill = (app: App, id: string) => app.viewStyle(selector(id))?.backgroundColor ?? null;
const capitalized = (text: string) => text.replace(/(^|\s)\p{L}/gu, (start) => start.toUpperCase());
const choiceColor = (app: App, id: string, label: string) => app.spanStyle(`${selector(id)} >> text:${capitalized(label)}`).color;

const keys = new Map([
  ["Escape", "escape"],
  ["Tab", "tab"],
  ["ArrowDown", "down"],
  ["ArrowUp", "up"],
  ["Enter", "enter"],
  ["Control+n", "ctrl+n"],
  ["Control+p", "ctrl+p"],
]);

const menuSelectors = thinkingPillStates.map(({ id }) => selector(`${id}-default`));

async function fixture(scheme: "light" | "dark" = "light", options: Omit<OpenOptions, "host"> = {}) {
  const app = await openUnit("thinking-pill", { colorScheme: scheme, ...options });
  await app.waitFor(selector(`${openId}-option-1`));
  return app;
}

async function replay(app: App, name: string) {
  const scenario = interactions.find((entry) => entry.id === `thinking-pill-${name}`);
  if (!scenario) throw new Error(`Missing interaction: ${name}`);
  for (const [index, step] of scenario.steps.entries()) {
    if (step.key) {
      const key = keys.get(step.key);
      if (!key) throw new Error(`Unsupported key: ${step.key}`);
      await app.keyboard.press(key);
      if (key === "escape" && !scenario.steps[index + 1]?.key?.startsWith("Arrow")) await app.waitUntil(() => menuSelectors.every((item) => !app.shows(item)));
    } else if ("press" in step && step.press) {
      if (step.press === disabledId) await expect(app.press(selector(step.press))).rejects.toThrow();
      else await app.press(selector(step.press));
    } else if ("hover" in step && step.hover) {
      await app.hover(selector(step.hover));
    } else if ("waitFor" in step && step.waitFor) {
      await app.waitFor(selector(step.waitFor));
    }
  }
}

async function expectClosed(app: App, id: string) {
  await app.waitUntil(() => !app.shows(selector(`${id}-default`)));
  expect(app.accessibility(selector(id))?.expanded ?? false).toBe(false);
}

describe("ThinkingPill", () => {
  for (const [scheme, react] of references) {
    test(`matches React's labeled state and menu row heights, fills, and text in ${scheme}`, async () => {
      const app = await fixture(scheme);
      const ids = [
        ...thinkingPillStates.flatMap(({ id }) => [id, `${id}-frame`]),
        `${openId}-default`,
        ...[0, 1, 2].map((index) => `${openId}-option-${index}`),
      ];
      for (const id of ids) {
        const expected = referenceNode(react.nodes, id);
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: fill(app, id) }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        if (expected.text) expect(app.texts()).toContain(capitalized(expected.text));
      }
      expect(app.viewStyle(selector(disabledId))?.opacity).toBe(Math.fround(0.6));
    });

    test(`hover has React's fill and leaves the menu closed in ${scheme}`, async () => {
      const app = await fixture(scheme);
      await replay(app, "hover");
      const expected = referenceNode(react.nodes, defaultId);
      if (!expected) throw new Error(`React did not render ${defaultId}`);
      expectReactBox({ id: defaultId, hover: fill(app, defaultId) }, { id: defaultId, hover: expected.states.hover.background });
      await expectClosed(app, defaultId);
    });
  }

  test("the trigger and each choice have accessible names; the current choice has the accent color", async () => {
    const app = await fixture();
    expect(app.accessibility(selector(openId))).toMatchObject({ role: "button", name: "medium", expanded: true });
    const rows = [["default", translatedDefault], ["option-0", "low"], ["option-1", "medium"], ["option-2", "high"]];
    for (const [suffix, label] of rows) {
      expect(app.accessibility(selector(`${openId}-${suffix}`))).toMatchObject({ role: "menuitem", name: label });
    }
    const nodes = references[0][1].nodes;
    const selected = referenceNode(nodes, `${openId}-option-1`);
    const unselected = referenceNode(nodes, `${openId}-option-0`);
    if (!selected || !unselected) throw new Error("React is missing menu choices");
    expect(choiceColor(app, `${openId}-option-1`, "medium")).toBe(selected.color);
    expect(choiceColor(app, `${openId}-option-0`, "low")).toBe(unselected.color);
    expect(selected.color).not.toBe(unselected.color);

    await replay(app, "open-default");
    expect(app.accessibility(selector(defaultId))).toMatchObject({ role: "button", name: translatedDefault, expanded: true });
    expect(choiceColor(app, `${defaultId}-default`, translatedDefault)).toBe(selected.color);
    expect(choiceColor(app, `${defaultId}-option-1`, "medium")).toBe(unselected.color);
  });

  for (const [action, id, value, label] of [
    ["select-option", defaultId, "high", "high"],
    ["select-default", selectedId, "", translatedDefault],
    ["same-option", selectedId, "medium", "medium"],
    ["keyboard", defaultId, "medium", "medium"],
    ["keyboard-previous", defaultId, "high", "high"],
    ["keyboard-up", defaultId, "high", "high"],
  ] as const) {
    test(`${action} reports the exact value once, updates the trigger, and closes`, async () => {
      const app = await fixture("light", action.startsWith("keyboard") ? { platform: "linux", clock: {} } : {});
      await replay(app, action);
      await expectClosed(app, id);
      expect(probeCount(app, `${id}:onChange`)).toBe(1);
      expect(probeCount(app, `${id}:onChange:${value}`)).toBe(1);
      expect(app.accessibility(selector(id))?.name).toBe(label);
    });
  }

  test("Escape closes without choosing and Tab reaches the next trigger", async () => {
    const app = await fixture("light", { platform: "linux" });
    await replay(app, "escape");
    await expectClosed(app, openId);
    expect(probeCount(app, `${openId}:onChange`)).toBe(0);
    await replay(app, "tab-focus");
    await expectClosed(app, selectedId);
    expect(probeCount(app, `${selectedId}:onChange`)).toBe(0);
  });

  test("the disabled pill is inert and never opens or calls onChange", async () => {
    const app = await fixture();
    await replay(app, "disabled-press");
    expect(app.accessibility(selector(disabledId))?.role ?? null).toBeNull();
    expect(app.shows(selector(`${disabledId}-default`))).toBe(false);
    expect(probeCount(app, `${disabledId}:onChange`)).toBe(0);
  });

  for (const [action, id, optionsCount] of [
    ["open-empty", "thinking-pill-empty", 0],
    ["open-unknown", "thinking-pill-unknown", 3],
    ["open-long-option", "thinking-pill-narrow", 1],
    ["open-rtl", "thinking-pill-rtl", 2],
  ] as const) {
    test(`${action} shows Default and exactly its supplied options`, async () => {
      const app = await fixture();
      await replay(app, action);
      expect(app.accessibility(selector(`${id}-default`))).toMatchObject({ role: "menuitem", name: translatedDefault });
      const state = thinkingPillStates.find((entry) => entry.id === id);
      for (let index = 0; index < optionsCount; index++) {
        expect(app.accessibility(selector(`${id}-option-${index}`))).toMatchObject({ role: "menuitem", name: state?.props.options[index] });
      }
      expect(app.shows(selector(`${id}-option-${optionsCount}`))).toBe(false);
      expect(probeCount(app, `${id}:onChange`)).toBe(0);
    });
  }

  test("the mobile trigger is 32 points tall and opens the same menu", async () => {
    const app = await openUnit("thinking-pill-mobile");
    const id = "thinking-pill-mobile";
    await app.waitFor(selector(id));
    expect(app.layout(selector(id))?.height).toBe(32);
    await app.press(selector(id));
    await app.waitFor(selector(`${id}-default`));
    expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name: translatedDefault, expanded: true });
  });
});
