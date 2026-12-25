import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { nestedRepoPickerStates } from "../../src/ui/nested-repo-picker.states";
import interactions from "../../units/nested-repo-picker/interactions.json";
import reactDark from "../../units/nested-repo-picker/react.dark.layout.json";
import reactLight from "../../units/nested-repo-picker/react.light.layout.json";
import { withoutTriggerSheen } from "../helpers/react-box";
import { withoutFocusLayer } from "../helpers/focus-layer";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const unit = "nested-repo-picker";
const base = `${unit}-base`;
const baseTrigger = `id:${base}`;
const label = "حدّد مستودعًا…";

async function play(app: App, scenario: typeof interactions[number]) {
  for (const step of scenario.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
    if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("NestedRepoPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      await app.waitFor(`id:${unit}-open-item-/src/tools/runner`);
      for (const key of ["shift+tab", "escape", "enter"]) await app.keyboard.press(key);
      await app.waitFor(`id:${unit}-open-item-/src/tools/runner`);
      expectReferenceBoxes(app, withoutFocusLayer(react, [`${unit}-open-item-/src/tools`]));
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    await app.waitFor(`id:${unit}-open-item-/src/tools/runner`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names each combobox and shows root, nested and external paths", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    for (const { id } of nestedRepoPickerStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "combobox", name: label, disabled: false });
    }
    for (const path of ["workspace", "services/api", "/projects/workspace-other", "projects/workspace/web"]) {
      expect(app.texts()).toContain(path);
    }
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openUnit(unit);
      await app.waitFor("id:fixture");
      if (scenario.id === `${unit}-hover-tooltip`) {
        // One picker of the page starts open, and React shows no hint while a list is open.
        await app.waitFor(`id:${unit}-open-item-/src/tools/runner`);
        await app.hover(`id:${scenario.from}`);
        await expect(app.waitFor(`id:${scenario.from}-tooltip`, { timeout: 1000 })).rejects.toThrow();
        await app.keyboard.press("escape");
        await app.waitFor(`id:${unit}-open-item-/src/tools/runner`, { state: "gone" });
        await app.hover(baseTrigger);
      }
      await play(app, scenario);
      switch (scenario.id) {
        case `${unit}-press-open`:
        case `${unit}-hover-option`:
          expect(app.accessibility(baseTrigger)?.expanded).toBe(true);
          expect(app.accessibility("role:listbox")?.role).toBe("listbox");
          expect(app.accessibility("role:option[workspace]")?.selected).toBe(true);
          expect(app.accessibility("role:option[services/api]")?.selected).toBe(false);
          expect(app.accessibility("role:option[web]")?.selected).toBe(false);
          expect(probeCount(app, `${base}:select`)).toBe(0);
          break;
        case `${unit}-open-unselected`:
          expect(app.accessibility(`id:${scenario.from}`)?.expanded).toBe(true);
          expect(app.accessibility("role:option[workspace]")?.selected).toBe(false);
          expect(app.accessibility("role:option[services/api]")?.selected).toBe(false);
          expect(app.accessibility("role:option[web]")?.selected).toBe(false);
          expect(probeCount(app, `${scenario.from}:select`)).toBe(0);
          break;
        case `${unit}-press-option`:
        case `${unit}-keyboard`:
          expect(app.accessibility(baseTrigger)?.expanded).toBe(false);
          expect(app.count(`${baseTrigger} >> text:services/api`)).toBe(1);
          expect(probeCount(app, `${base}:select`)).toBe(1);
          break;
        case `${unit}-escape`:
          expect(app.accessibility(baseTrigger)?.expanded).toBe(false);
          expect(app.count(`${baseTrigger} >> text:workspace`)).toBe(1);
          expect(probeCount(app, `${base}:select`)).toBe(0);
          break;
        case `${unit}-hover-tooltip`:
          expect(app.texts()).toContain("تبديل المستودع");
          break;
      }
    });
  }

  test("pressing the empty picker cannot select a repository", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    await app.press(`id:${unit}-empty`);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${unit}-empty:select`)).toBe(0);
  });
});
