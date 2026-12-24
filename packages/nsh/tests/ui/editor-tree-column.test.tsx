import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { COLUMN_WIDTH, editorTreeColumnStates, FILE_NAME } from "../../src/ui/editor-tree-column.states";
import reactDark from "../../units/editor-tree-column/react.dark.layout.json";
import reactLight from "../../units/editor-tree-column/react.light.layout.json";
import interactions from "../../units/editor-tree-column/interactions.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

const RIGHT = "editor-tree-column-right";
const GRIP = `id:${RIGHT}-grip`;
const FILE = `id:${RIGHT}-file`;

describe("EditorTreeColumn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("editor-tree-column", { colorScheme: scheme });
      for (const { id } of editorTreeColumnStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // A React box without area paints nothing, and the test engine keeps no layout for one.
        if (expected.bounds.width === 0 || expected.bounds.height === 0) {
          expect({ id, drawn: app.layout(`id:${id}`) }).toEqual({ id, drawn: null });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    for (const { id, steps } of interactions) {
      test(`${id} has React's hover fill (${scheme})`, async () => {
        const app = await openUnit("editor-tree-column", { colorScheme: scheme });
        for (const { hover } of steps) await expectHoverFill(app, react, hover);
      });
    }
  }

  test("shows React's texts", async () => {
    const app = await openUnit("editor-tree-column");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only a visible split exposes a named resize grip", async () => {
    const app = await openUnit("editor-tree-column");
    for (const { id, props } of editorTreeColumnStates) {
      const grip = `id:${id}-grip`;
      if (props.visible && !props.fill) {
        expect(app.accessibility(grip)).toMatchObject({ role: "adjustable", label: "Resize context panel" });
      } else {
        expect(app.count(grip)).toBe(0);
      }
    }
    expect(app.accessibility(FILE)).toMatchObject({ role: "button", label: FILE_NAME });
    expect(app.accessibility("id:editor-tree-column-hidden-file")).toBeNull();
    expect(app.count("role:button[README.md]")).toBe(1);
    await expect(app.press("id:editor-tree-column-hidden-file")).rejects.toThrow();
    expect(probeCount(app, "editor-tree-column-hidden:file")).toBe(0);
  });

  test("the grip does not intercept Tab or Enter from the file row", async () => {
    const app = await openUnit("editor-tree-column");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${RIGHT}:file`)).toBe(1);
    expect(probeCount(app, `width:${COLUMN_WIDTH}`)).toBe(0);
    expect(probeCount(app, "editor-tree-column-hidden:file")).toBe(0);
  });

  test("release outside the grip commits the live width once and restores file presses", async () => {
    const app = await openUnit("editor-tree-column");
    if (!headless(app)) return;
    await app.dragAndHold(GRIP, { x: -40 });
    expect(app.layout(`id:${RIGHT}`)?.width).toBe(280);
    expect(probeCount(app, "width:280")).toBe(0);
    expect(app.layout("id:editor-tree-column-left")?.width).toBe(COLUMN_WIDTH);
    await app.drop();
    expect(probeCount(app, "width:280")).toBe(1);
    expect(app.layout("id:editor-tree-column-left")?.width).toBe(280);
    await app.press(FILE);
    expect(probeCount(app, `${RIGHT}:file`)).toBe(1);
  });

  test("the app becoming inactive ends the resize before release", async () => {
    const app = await openUnit("editor-tree-column");
    if (!headless(app)) return;
    await app.dragAndHold(GRIP, { x: -20 });
    expect(probeCount(app, "width:260")).toBe(0);
    await app.setLifecycle("inactive");
    expect(probeCount(app, "width:260")).toBe(1);
    expect(app.layout("id:editor-tree-column-left")?.width).toBe(260);
    await app.drop();
    await app.setLifecycle("active");
    await app.press(FILE);
    expect(probeCount(app, "width:260")).toBe(1);
    expect(probeCount(app, `${RIGHT}:file`)).toBe(1);
  });

  test("release on the moving grip keeps the last width", async () => {
    const app = await openUnit("editor-tree-column");
    await app.drag("id:editor-tree-column-left-grip", { x: 40 });
    expect(app.layout("id:editor-tree-column-left")?.width).toBe(280);
    expect(probeCount(app, "width:280")).toBe(1);
    expect(probeCount(app, `${RIGHT}:file`)).toBe(0);
  });

  test("a right-side grip mirrors in RTL and clamps to the stored width limits", async () => {
    const app = await openUnit("editor-tree-column");
    const column = "id:editor-tree-column-rtl";
    const grip = `${column}-grip`;
    const before = app.layout(column);
    const handle = app.layout(grip);
    expect(handle?.width).toBe(3);
    expect((handle?.x ?? 0) + 3).toBe((before?.x ?? 0) + COLUMN_WIDTH);
    await app.drag(grip, { x: 300 });
    expect(app.layout(column)?.width).toBe(480);
    expect(probeCount(app, "width:480")).toBe(1);
    await app.drag(grip, { x: -360 });
    expect(app.layout(column)?.width).toBe(200);
    expect(probeCount(app, "width:200")).toBe(1);
  });
});
