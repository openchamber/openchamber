import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App } from "nsh/test";

import { sessionRowRenameStates } from "../../src/ui/session-row-rename.states";
import interactions from "../../units/session-row-rename/interactions.json";
import reactDark from "../../units/session-row-rename/react.dark.layout.json";
import reactLight from "../../units/session-row-rename/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "session-row-rename";
const TREE = "session-row-rename-tree";
const NESTED = `${TREE}-nested`;

async function play(app: App, suffix: string) {
  const scene = interactions.find(({ id }) => id === `${UNIT}-${suffix}`);
  if (!scene) throw new Error(`Missing interaction: ${suffix}`);
  for (const step of scene.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
  }
}

describe("SessionRowRename", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row and its form are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const id of sessionRowRenameStates.flatMap((state) => [state.id, ...["frame", "form", "input", "save", "cancel"].map((part) => `${state.id}-${part}`)])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the field is named Rename and the buttons say what they do", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("label:Rename")).toBeGreaterThan(0);
    expect(app.accessibility(`id:${TREE}-save`)?.name).toBe("Save session name");
    expect(app.accessibility(`id:${TREE}-save`)?.role).toBe("button");
    expect(app.accessibility(`id:${TREE}-cancel`)?.name).toBe("Cancel renaming session");
  });

  test("the check saves the draft once", async () => {
    const app = await openUnit(UNIT);
    await play(app, "saved");
    expect(probeCount(app, `${TREE}:onSave:Fix the sidebar scroll`)).toBe(1);
  });

  test("Return in the field saves the draft", async () => {
    const app = await openUnit(UNIT);
    await play(app, "keyboard-saved");
    expect(probeCount(app, "session-row-rename-tree-nested:setDraft:Renamed")).toBe(1);
    expect(probeCount(app, "session-row-rename-tree-nested:onSave:Renamed")).toBe(1);
  });

  test("the cross cancels once", async () => {
    const app = await openUnit(UNIT);
    await play(app, "cancelled");
    expect(probeCount(app, `${TREE}:onCancel`)).toBe(1);
  });

  test("Escape cancels the focused field without saving the typed draft", async () => {
    const app = await openUnit(UNIT, {}, { state: NESTED });
    await play(app, "keyboard-cancelled");
    expect(probeCount(app, `${NESTED}:setDraft:Draft`)).toBe(1);
    expect(probeCount(app, `${NESTED}:onCancel`)).toBe(1);
    expect(probeCount(app, `${NESTED}:onSave:Draft`)).toBe(0);
  });

  for (const key of ["enter", "escape"]) {
    test(`IME composition does not treat ${key} as a rename action`, async () => {
      const app = await openUnit(UNIT, {}, { state: NESTED });
      await app.compose(`id:${NESTED}-input`, "下書き");
      await app.keyboard.press(key);
      expect(probeCount(app, `${NESTED}:onCancel`)).toBe(0);
      expect(app.storage().__probe__ ?? "").not.toContain(`${NESTED}:onSave:`);
    });
  }

  test("the timeline row shows the reference with its extra count; the compact one only the mark", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("#1234");
    expect(app.texts()).toContain("+2");
    const compact = "session-row-rename-timeline-compact";
    const appCompact = await openUnit(UNIT, {}, { state: compact });
    expect(appCompact.count(`id:${compact}-ref`)).toBe(1);
    expect(appCompact.texts()).not.toContain("#1234");
    expect(app.count("id:session-row-rename-timeline-machine-generic-goal")).toBe(1);
  });

  test("an active row is selected unless it repeats the one above", async () => {
    const app = await openUnit(UNIT);
    const active = app.viewStyle("id:session-row-rename-timeline-active")?.backgroundColor ?? null;
    const repeat = app.viewStyle("id:session-row-rename-timeline-repeat")?.backgroundColor ?? null;
    expect(active).not.toBeNull();
    expect(repeat).toBeNull();
  });
});
