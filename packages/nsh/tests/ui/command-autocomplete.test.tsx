import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { commandAutocompleteStates, interactiveCommandAutocomplete } from "../../src/ui/command-autocomplete.states";
import interactions from "../../units/command-autocomplete/interactions.json";
import reactDark from "../../units/command-autocomplete/react.dark.layout.json";
import reactLight from "../../units/command-autocomplete/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "command-autocomplete";
const ID = interactiveCommandAutocomplete;
const INPUT = `id:${ID}-input`;
const KEYS = new Map([["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "enter"], ["Tab", "tab"], ["Escape", "escape"], ["-", "minus"]]);
type LayoutNode = { testID?: string | null; text?: string | null; bounds: { height: number }; background: string | null };
const selector = (id: string) => `id:${id}`;
const row = (index: number) => selector(`${ID}-row-${index}`);

async function play(app: App, scenario: typeof interactions[number]) {
  for (const step of scenario.steps) {
    if ("type" in step && step.type !== undefined) await app.type(selector(step.type), step.text);
    if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(selector(step.waitFor));
    if ("hover" in step && step.hover !== undefined) await app.hover(selector(step.hover));
    if ("press" in step && step.press !== undefined) await app.press(selector(step.press));
    if ("key" in step && step.key !== undefined) await app.keyboard.press(KEYS.get(step.key) ?? step.key);
  }
}

describe("CommandAutocomplete", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React popup height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of commandAutocompleteStates.filter(({ isolated }) => !isolated)) {
        const expected = react.nodes.find((node: LayoutNode) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(selector(id)) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text && !node.testID?.includes("-row-")) expect(texts).toContain(node.text);
    }
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(UNIT, {}, { state: scenario.from });
      await play(app, scenario);
      switch (scenario.id) {
        case `${UNIT}-open`:
          expect(app.accessibility(selector(ID))?.role).toBe("listbox");
          expect(app.accessibility(selector(ID))?.label).toBe("Command Palette");
          expect(app.accessibility(INPUT)?.label).toBe("Plan, build, or ask");
          expect(app.accessibility(selector(`${ID}-outside`))?.role).toBe("button");
          expect(app.accessibility(selector(`${ID}-outside`))?.name).toBe("Close");
          for (const [index, command] of ["apply-patch", "apply-patch-fix", "apply-patch-plan"].entries()) {
            const option = app.accessibility(row(index));
            expect(option?.role).toBe("option");
            expect(option?.label).toBe(`/${command}`);
            expect(option?.disabled).toBe(false);
            expect(option?.selected).toBe(index === 0);
          }
          expect(probeCount(app, `${ID}:refresh`)).toBe(1);
          break;
        case `${UNIT}-keyboard-highlight`:
        case `${UNIT}-hover-highlight`:
          expect(app.accessibility(row(0))?.selected).toBe(false);
          expect(app.accessibility(row(1))?.selected).toBe(true);
          expect(app.count("role:tooltip")).toBe(0);
          break;
        case `${UNIT}-enter-pick`:
        case `${UNIT}-tab-pick`:
        case `${UNIT}-pointer-pick`: {
          const first = scenario.id === `${UNIT}-pointer-pick`;
          const last = scenario.id === `${UNIT}-tab-pick`;
          const name = first ? "apply-patch" : last ? "apply-patch-plan" : "apply-patch-fix";
          expect(probeCount(app, `${ID}:select:${name}`)).toBe(1);
          expect(probeCount(app, `${ID}:close`)).toBe(0);
          expect(app.count(selector(ID))).toBe(0);
          break;
        }
        case `${UNIT}-escape`:
        case `${UNIT}-outside`:
          expect(probeCount(app, `${ID}:close`)).toBe(1);
          expect(app.count(selector(ID))).toBe(0);
          if (scenario.id === `${UNIT}-outside`) expect(probeCount(app, `${ID}:outside`)).toBe(1);
          break;
        case `${UNIT}-wrapped-scroll`:
          expect(app.accessibility(row(8))?.selected).toBe(true);
          expect(app.layout(row(8))?.clipped).toBe(false);
          break;
        case `${UNIT}-query-reset`:
          expect(app.accessibility(row(0))?.selected).toBe(true);
          break;
      }
    });
  }

  test("a project command reads name, normalized description and scope without a tooltip", async () => {
    const id = `${UNIT}-reference-row`;
    const app = await openUnit(UNIT, {}, { state: id });
    const texts = app.texts();
    const name = texts.indexOf("/oc-scroll");
    expect(texts.slice(name, name + 2)).toEqual(["/oc-scroll", "First details"]);
    expect(texts[name + 2]?.toLowerCase()).toBe("project");
    await app.hover(selector(`${id}-row-0`));
    await app.wait(700);
    expect(app.count("role:tooltip")).toBe(0);
    await app.press(selector(`${id}-row-0`));
    expect(probeCount(app, `${id}:select:oc-scroll`)).toBe(1);
  });

  test("caret placement keeps its explicit height and the phone omits the keyboard hint", async () => {
    const app = await openUnit(UNIT);
    expect(app.layout(selector(`${UNIT}-below`))?.height).toBe(120);
    const id = `${UNIT}-mobile`;
    const phone = await openUnit(UNIT, {}, { state: id });
    expect(phone.layout(selector(id))?.height).toBe(120);
    expect(phone.count(selector(`${id}-hint`))).toBe(0);
  });

  test("Goal Mode hides only the unscoped OpenCode goal", async () => {
    const hidden = await openUnit(UNIT, {}, { state: `${UNIT}-goal-hidden` });
    expect(hidden.count("role:option[/goal]")).toBe(0);
    for (const scope of ["visible", "user", "project"]) {
      const id = `${UNIT}-goal-${scope}`;
      const app = await openUnit(UNIT, {}, { state: id });
      expect(app.count("role:option[/goal]")).toBe(1);
      await app.press(selector(`${id}-row-0`));
      expect(probeCount(app, `${id}:select:goal`)).toBe(1);
    }
  });

  test("empty results never select a command; Escape still closes", async () => {
    const app = await openUnit(UNIT, {}, { state: ID });
    await app.type(INPUT, "/zzzzzzzzzzzzz");
    await app.waitFor(selector(`${ID}-empty`));
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    await app.keyboard.press("tab");
    expect(app.count("role:option")).toBe(0);
    expect(probeCount(app, `${ID}:close`)).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${ID}:close`)).toBe(1);
  });

  test("Ctrl+N and Ctrl+P move the highlight with the draft field focused", async () => {
    const app = await openUnit(UNIT, {}, { state: ID });
    await app.type(INPUT, "/apply-patch");
    await app.keyboard.press("ctrl+n");
    expect(app.accessibility(row(1))?.selected).toBe(true);
    await app.keyboard.press("ctrl+p");
    expect(app.accessibility(row(0))?.selected).toBe(true);
  });

  test("a touch drag cancels the press and a tap selects once", async () => {
    const app = await openUnit(UNIT, { platform: "ios" }, { state: ID });
    await app.type(INPUT, "/apply-patch");
    await app.waitFor(row(0));
    await app.drag(row(0), { x: 0, y: 54 });
    expect(app.count(selector(ID))).toBe(1);
    expect(probeCount(app, `${ID}:select:apply-patch`)).toBe(0);
    await app.press(row(0));
    expect(probeCount(app, `${ID}:select:apply-patch`)).toBe(1);
    expect(app.count(selector(ID))).toBe(0);
  });
});
