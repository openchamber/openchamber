import { describe, expect, test } from "nsh/test";

import { toolBlockLineStates } from "../../src/ui/tool-block-line.states";
import reactDark from "../../units/tool-block-line/react.dark.layout.json";
import reactLight from "../../units/tool-block-line/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

const reference = { light: reactLight, dark: reactDark };

describe("Tool block line", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`matches the React strip, stroke, body insets and disclosure layout in ${scheme}`, async () => {
      const app = await openUnit("tool-block-line", { colorScheme: scheme });
      expect(app.layout("id:fixture")).toMatchObject({
        width: reference[scheme].root.width,
        height: reference[scheme].root.height,
      });

      for (const node of reference[scheme].nodes) {
        // Summary labels have intrinsic glyph widths; the window comparison measures those.
        if (node.testID.endsWith("-label")) continue;
        const selector = `id:${node.testID}`;
        expect(app.layout(selector)).toMatchObject(node.bounds);
        expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: node.background });
      }

      const visibleText = toolBlockLineStates.flatMap((state) => {
        if (state.kind === "line") return [];
        if (state.kind === "body") return [state.text];
        return state.initiallyOpen ? [state.summary, state.text] : [state.summary];
      });
      expect(app.texts()).toEqual(visibleText);
    });
  }

  test("the strip and stroke each invoke the callback once without pressing the parent", async () => {
    const app = await openUnit("tool-block-line", {}, { interactive: "1" });
    for (const id of ["line-offset-ltr", "line-offset-rtl", "body-ltr"]) {
      const strip = `id:${id}-strip`;
      expect(app.accessibility(strip)).toBe(null);
      await app.press(strip, { position: { x: 2, y: 8 } });
      expect(probeCount(app, `${id}:toggle`)).toBe(1);
      await app.press(strip, { position: { x: id.endsWith("-rtl") ? 5.5 : 6.5, y: 8 } });
      expect(probeCount(app, `${id}:toggle`)).toBe(2);
      expect(probeCount(app, `${id}:parent`)).toBe(0);
    }
    expect(probeCount(app, "outer-disclosure")).toBe(0);
  });

  test("offset, body style and callback changes reach the mounted views", async () => {
    const app = await openUnit("tool-block-line", {}, { interactive: "1" });
    expect(app.layout("id:line-default-strip")).toMatchObject({ y: 16, height: 24 });
    expect(app.viewStyle("id:body-ltr-stroke")?.effectiveOpacity).toBe(1);

    await app.host.send("tool-block-line:update");

    expect(app.layout("id:line-default-strip")).toMatchObject({ y: 19, height: 16 });
    expect(app.layout("id:line-default-stroke")).toMatchObject({ y: 19, height: 16 });
    expect(app.viewStyle("id:body-ltr-stroke")?.effectiveOpacity).toBe(0.5);
    for (const id of ["line-default", "body-ltr"]) {
      await app.press(`id:${id}-strip`, { position: { x: 2, y: 8 } });
      expect(probeCount(app, `${id}:updated`)).toBe(1);
      expect(probeCount(app, `${id}:toggle`)).toBe(0);
    }
  });

  test("with no callback, the line closes the nearest disclosure and the summary reopens it", async () => {
    const app = await openUnit("tool-block-line", {}, { interactive: "1" });
    const open = "id:details-open-summary";
    const closed = "id:details-closed-summary";
    expect(app.accessibility(open)?.expanded).toBe(true);
    expect(app.accessibility(closed)?.expanded).toBe(false);
    expect(app.shows("id:details-closed-strip")).toBe(false);

    await app.press("id:details-open-strip", { position: { x: 2, y: 8 } });
    expect(app.accessibility(open)?.expanded).toBe(false);
    expect(app.shows("id:details-open-text")).toBe(false);
    await app.press(closed);
    expect(app.accessibility(closed)?.expanded).toBe(true);
    expect(app.shows("id:details-closed-text")).toBe(true);
    await app.press("id:details-closed-strip", { position: { x: 2, y: 8 } });
    expect(app.accessibility(closed)?.expanded).toBe(false);
    expect(app.shows("id:details-closed-text")).toBe(false);
    await app.press(open);
    expect(app.accessibility(open)?.expanded).toBe(true);
    expect(app.shows("id:details-open-text")).toBe(true);

    for (const id of ["details-open", "details-closed"]) {
      expect(probeCount(app, `${id}:open`)).toBe(1);
      expect(probeCount(app, `${id}:close`)).toBe(1);
    }
    expect(probeCount(app, "outer-disclosure")).toBe(0);
  });
});
