import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { themeBackdropFrameHeight, themeBackdropStates } from "../../src/ui/theme-backdrop.states";
import reactDark from "../../units/theme-backdrop/react.dark.layout.json";
import reactLight from "../../units/theme-backdrop/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ThemeBackdrop", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("theme-backdrop", { colorScheme: scheme });
      for (const { id } of themeBackdropStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
      }
    });
  }

  test("keeps the window width and stays pinned to the workspace end in both directions", async () => {
    const app = await openUnit("theme-backdrop", { width: 1280 });
    for (const viewport of [1280, 960]) {
      await app.setViewport(viewport, 800);
      for (const { id, width, direction } of themeBackdropStates) {
        const frame = app.layout(`id:${id}-frame`);
        const backdrop = app.layout(`id:${id}`);
        expect(frame).not.toBeNull();
        expect(backdrop).not.toBeNull();
        if (!frame || !backdrop) continue;
        expect({ x: frame.x, width: frame.width }).toEqual({
          x: direction === "rtl" ? 0 : viewport - width,
          width,
        });
        expect({ x: backdrop.x, y: backdrop.y, width: backdrop.width, height: backdrop.height }).toEqual({
          x: 0, y: frame.y, width: viewport, height: themeBackdropFrameHeight,
        });
      }
    }
  });

  test("the painted layer leaves the covered control accessible and clickable", async () => {
    const app = await openUnit("theme-backdrop", {}, { case: "theme-backdrop-pointer" });
    const control = "id:theme-backdrop-covered-control";
    expect(app.accessibility(control)).toMatchObject({ name: "Workspace control", role: "button", disabled: false });
    expect(app.accessibility("id:theme-backdrop-cover")).toBeNull();
    await app.press(control);
    expect(probeCount(app, "theme-backdrop-covered-press")).toBe(1);
  });

  test("shows React's texts and keeps the decoration out of accessibility", async () => {
    const app = await openUnit("theme-backdrop");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual([]);
    for (const { id } of themeBackdropStates) {
      const node = app.accessibility(`id:${id}`);
      expect(node?.role ?? null).toBeNull();
      expect(node?.label ?? null).toBeNull();
    }
  });
});
