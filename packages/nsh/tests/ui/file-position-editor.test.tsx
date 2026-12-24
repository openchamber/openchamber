import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  baseEditorId, filePositionEditorActions, filePositionEditorStates, shortSource,
  targetAnchor, targetHead, targetLine, targetScroll,
} from "../../src/ui/file-position-editor.states";
import interactions from "../../units/file-position-editor/interactions.json";
import reactDark from "../../units/file-position-editor/react.dark.layout.json";
import reactLight from "../../units/file-position-editor/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  text: string | null;
  background: string | null;
};

const unit = "file-position-editor";
const [select, close, open, shorten] = filePositionEditorActions;
const selector = (id: string) => `id:${id}`;
const referenceNodes: ReferenceNode[] = reactLight.nodes;

async function play(app: App, scenario: (typeof interactions)[number]) {
  for (const step of scenario.steps) {
    if (step.press) await app.press(selector(step.press));
    if ("key" in step && step.key) await app.keyboard.press(step.key === "Control+f" ? "mod+f" : step.key.toLowerCase());
    if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

describe("FilePositionEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every editor frame has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const state of filePositionEditorStates) {
        const id = `${state.id}-frame`;
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected).toBeDefined();
        expect(expected?.bounds.height).toBeGreaterThan(0);
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(selector(id))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, { id, fill: expected?.background });
        expect(app.shows(selector(state.id))).toBe(!state.detached);
      }
    });
  }

  test("shows React's button and file text", async () => {
    const app = await openUnit(unit);
    for (const { id } of filePositionEditorActions) {
      const expected = referenceNodes.find(node => node.testID === id)?.text;
      expect(expected).toBeTruthy();
      expect(app.texts()).toContain(expected);
    }

    for (const state of filePositionEditorStates) {
      if (state.detached || !state.value) continue;
      // CodeMirror redraws some lines without the ids the fixture gave them. Their text is then the editor's own.
      const lines = referenceNodes.filter(node => node.testID.startsWith(`${state.id}-line-`));
      let drawn = lines.length > 0
        ? lines.map(({ text }) => text ?? "").join("")
        : referenceNodes.find(node => node.testID === state.id)?.text ?? "";
      expect(drawn).toBeTruthy();
      for (const line of state.value.split("\n")) {
        expect({ id: state.id, line, next: drawn.slice(0, line.length) }).toEqual({ id: state.id, line, next: line });
        drawn = drawn.slice(line.length);
        await app.waitUntil(() => probeCount(app, `${state.id}:line:${line}`) === 1);
      }
      expect(drawn).toBe("");
    }
  });

  test("reopening restores the last caret direction and scroll before delivering the view", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => probeCount(app, `${baseEditorId}:ready`) === 1);
    await play(app, interactions[0]);
    const position = `${targetLine}:${targetAnchor}:${targetLine}:${targetHead}:${targetScroll}`;
    await app.waitUntil(() => probeCount(app, `${baseEditorId}:position:${position}`) === 1);
    expect(probeCount(app, `${baseEditorId}:ready`)).toBe(2);
    expect(probeCount(app, `${baseEditorId}:destroy`)).toBe(1);
    for (const { id } of [select, close, open]) expect(probeCount(app, id)).toBe(1);
  });

  test("reopening a shorter file clamps both ends of the old selection in UTF-16", async () => {
    const app = await openUnit(unit);
    await play(app, interactions[1]);
    const end = shortSource.length;
    await app.waitUntil(() => Object.values(app.storage()).join("\n").includes(`${baseEditorId}:position:0:${end}:0:${end}:`));
    expect(probeCount(app, `${baseEditorId}:line:${shortSource}`)).toBe(1);
    for (const { id } of [select, close, shorten]) expect(probeCount(app, id)).toBe(1);
  });

  test("the toolbar has named buttons and disabled actions never run", async () => {
    const app = await openUnit(unit);
    for (const { id } of filePositionEditorActions) {
      const expected = referenceNodes.find(node => node.testID === id)?.text;
      const node = app.accessibility(selector(id));
      expect(node?.role).toBe("button");
      expect(node?.name).toBe(expected);
      expect(node?.disabled).toBe(id === open.id || id === shorten.id);
    }
    for (const { id } of [open, shorten]) {
      await expect(app.press(selector(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, id)).toBe(0);
    }
    await app.press(selector(close.id));
    expect(app.accessibility(selector(select.id))?.disabled).toBe(true);
    expect(app.accessibility(selector(close.id))?.disabled).toBe(true);
    for (const { id } of [select, close]) {
      await expect(app.press(selector(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(probeCount(app, select.id)).toBe(0);
    expect(probeCount(app, close.id)).toBe(1);
  });

  test("the editor is an unnamed textbox, including when its content is read-only", async () => {
    const app = await openUnit(unit);
    for (const id of [baseEditorId, `${unit}-readonly`]) {
      const node = app.accessibility(selector(id));
      expect(node).not.toBeNull();
      expect(app.value(selector(id))).toBe(filePositionEditorStates.find(state => state.id === id)?.value);
      if (!headless(app)) expect(node?.role).toBe("textbox");
      expect(node?.label ?? "").toBe("");
    }
  });

  test("the focused editor opens Find from the keyboard, and Escape returns focus to the editor", async () => {
    const app = await openUnit(unit);
    await play(app, interactions[2]);
    expect(probeCount(app, `${baseEditorId}:search:true`)).toBe(1);
    expect(probeCount(app, `${baseEditorId}:search:false`)).toBe(1);
    await app.keyboard.press("mod+f");
    expect(probeCount(app, `${baseEditorId}:search:true`)).toBe(2);
  });
});
