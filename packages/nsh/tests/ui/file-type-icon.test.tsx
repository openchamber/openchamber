import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fileTypeIconStates } from "../../src/ui/file-type-icon.states";
import reactDark from "../../units/file-type-icon/react.dark.layout.json";
import reactLight from "../../units/file-type-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...fileTypeIconStates];

describe("FileTypeIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("file-type-icon", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("file-type-icon");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an icon is a 16-point square that does not shrink, and a class resizes it", async () => {
    const app = await openUnit("file-type-icon");
    for (const { id, props } of states) {
      const box = app.layout(`id:${id}`);
      const side = props.class === "size-5" ? 20 : 16;
      expect({ id, width: box?.width, height: box?.height }).toEqual({ id, width: side, height: side });
    }
  });

  test("every state draws an icon, the document icon when the resolved source is absent (fallback and folder paths)", async () => {
    const app = await openUnit("file-type-icon");
    for (const { id } of states) expect({ id, shown: app.shows(`id:${id}`) }).toEqual({ id, shown: true });
    expect(app.layout("id:file-type-icon-fallback")?.width).toBe(16);
    expect(app.layout("id:file-type-icon-folder")?.width).toBe(16);
  });

  test("the icon is decoration: hidden from assistive technologies, with no role or label", async () => {
    const app = await openUnit("file-type-icon");
    for (const { id } of states) expect({ id, node: app.accessibility(`id:${id}`) }).toEqual({ id, node: null });
  });

  test("a light and a dark scheme draw the icon in the same box", async () => {
    const app = await openUnit("file-type-icon", { colorScheme: "dark" });
    const dark = app.layout("id:file-type-icon-light-variant");
    await app.setColorScheme("light");
    const light = app.layout("id:file-type-icon-light-variant");
    expect({ width: light?.width, height: light?.height, x: light?.x, y: light?.y }).toEqual({ width: dark?.width, height: dark?.height, x: dark?.x, y: dark?.y });
  });

  test("an icon whose asset fails to load keeps its box, as React's use of a missing symbol does", async () => {
    const app = await openUnit("file-type-icon");
    await app.failImages("*");
    for (const { id, props } of states) {
      const side = props.class === "size-5" ? 20 : 16;
      expect({ id, height: app.layout(`id:${id}`)?.height }).toEqual({ id, height: side });
    }
  });

  test("right to left, the icon sits at the start of its line, on the right", async () => {
    const app = await openUnit("file-type-icon");
    const frame = app.layout("id:file-type-icon-rtl-frame");
    const icon = app.layout("id:file-type-icon-rtl");
    expect(Math.round((icon?.x ?? 0) + (icon?.width ?? 0))).toBe(Math.round((frame?.x ?? 0) + (frame?.width ?? 0)));
  });
});
