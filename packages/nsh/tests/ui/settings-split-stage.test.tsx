import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { settingsSplitStageStates, settingsSplitStageTranslatedText } from "../../src/ui/settings-split-stage.states";
import interactions from "../../units/settings-split-stage/interactions.json";
import reactDark from "../../units/settings-split-stage/react.dark.layout.json";
import reactLight from "../../units/settings-split-stage/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-split-stage";
const openItem = `id:${unit}-sidebar-open`;
const back = `id:${unit}-sidebar-back`;

describe("SettingsSplitStage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every stage has React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of settingsSplitStageStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not capture ${id}`);
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, {
          id,
          height: expected.bounds.height,
          fill: expected.background,
        });
      }
    });

    for (const { id, steps } of interactions) {
      test(`${id} (${scheme})`, async () => {
        const app = await openUnit(unit, { colorScheme: scheme });
        expect(app.accessibility(openItem)).toMatchObject({ role: "button", name: "Skills", disabled: false });
        expect(app.shows(back)).toBe(false);
        for (const step of steps) {
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
          if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }
        const returned = id === `${unit}-return-by-press`;
        expect(probeCount(app, "open")).toBe(1);
        expect(probeCount(app, "back")).toBe(returned ? 1 : 0);
        expect(probeCount(app, "sidebar-mounted")).toBe(1);
        expect(app.shows(openItem)).toBe(returned);
        if (returned) {
          expect(app.shows(back)).toBe(false);
        } else {
          expect(app.accessibility(openItem)).toBeNull();
          expect(app.accessibility(back)).toMatchObject({ role: "button", name: "Back", disabled: false });
        }
      });
    }
  }

  test("the visible slots share height and a single slot fills the stage", async () => {
    const app = await openUnit(unit);
    for (const [state, expectedOffset] of [["both", 50], ["detail", 0]] as const) {
      const id = `id:${unit}-${state}`;
      const stage = app.layout(id);
      const page = app.layout(`${id}-page`);
      expect(stage).not.toBeNull();
      expect(page).not.toBeNull();
      expect((page?.y ?? 0) - (stage?.y ?? 0)).toBe(expectedOffset);
    }
  });

  test("Back restores the sidebar at its prior scroll offset", async () => {
    const app = await openUnit(unit);
    const start = app.layout(openItem)?.y;
    if (start === undefined) throw new Error("The sidebar item is missing");
    await app.scroll(openItem, 8);
    const scrolled = app.layout(openItem)?.y;
    expect(scrolled).toBeLessThan(start);
    await app.press(openItem);
    await app.press(back);
    expect(app.layout(openItem)?.y).toBe(scrolled);
  });

  test("each pane catches errors from its own children", async () => {
    const app = await openUnit(unit);
    for (const pane of ["sidebar", "detail"]) {
      expect(app.shows(`id:${unit}-${pane}-error >> text:Something went wrong`)).toBe(true);
    }
  });

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    expect(texts).toContain(settingsSplitStageTranslatedText);
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      if (node.testID?.endsWith("-error")) {
        expect(texts.join("")).toContain(node.text);
      } else {
        expect(texts).toContain(node.text);
      }
    }
  });
});
