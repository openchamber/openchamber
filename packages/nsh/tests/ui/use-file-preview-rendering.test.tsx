import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { previewResultText, useFilePreviewRenderingStates } from "../../src/ui/use-file-preview-rendering.states";
import reactDark from "../../units/use-file-preview-rendering/react.dark.layout.json";
import reactLight from "../../units/use-file-preview-rendering/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...useFilePreviewRenderingStates];
const TS_PATH = "/workspace/openchamber/src/greet.ts";
const MD_PATH = "/workspace/openchamber/README.md";
const HTML_PATH = "/workspace/openchamber/index.html";
const result = (showCanvas: boolean, isLargeFile: boolean, assetsColorScheme: string | null, widgetCount: number) =>
  previewResultText({ showCanvas, isLargeFile, assetsColorScheme, widgetCount });

describe("useFilePreviewRendering", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-file-preview-rendering", { colorScheme: scheme });
      for (const id of states.flatMap((state) => [state.id, `${state.id}-result`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("the code view fills its pane and shows the file's text", async () => {
    const app = await openUnit("use-file-preview-rendering");
    for (const { id, height } of states) {
      expect({ id, height: app.layout(`id:${id}`)?.height }).toEqual({ id, height });
    }
    expect(app.shows("label:greet.ts")).toBe(true);
    expect(app.shows("label:NOTES")).toBe(true);
  });

  test("each state reports React's canvas, large file, markdown assets and comment widgets", async () => {
    const app = await openUnit("use-file-preview-rendering");
    const expected = {
      "use-file-preview-rendering-wrapped": result(false, false, null, 0),
      "use-file-preview-rendering-large": result(false, true, null, 0),
      "use-file-preview-rendering-canvas": result(true, false, null, 0),
      "use-file-preview-rendering-canvas-edit": result(false, false, null, 0),
      "use-file-preview-rendering-markdown": result(false, false, "light", 0),
      "use-file-preview-rendering-markdown-dark": result(false, false, "dark", 0),
      "use-file-preview-rendering-commenting": result(false, false, null, 1),
    };
    const texts = app.texts();
    for (const [id, text] of Object.entries(expected)) expect({ id, shown: texts.includes(text) && app.count(`id:${id}-result`) === 1 }).toEqual({ id, shown: true });
  });

  test("the canvas waits for the file to be ready: loading, an error or another loaded file keep it hidden", async () => {
    const app = await openUnit("use-file-preview-rendering");
    for (const id of ["loading", "error", "stale"]) {
      expect({ id, hidden: app.texts().includes(result(false, false, null, 0)) && app.count(`id:use-file-preview-rendering-${id}-result`) === 1 }).toEqual({ id, hidden: true });
    }
    expect(app.texts().filter((text) => text === result(true, false, null, 0)).length).toBe(1);
  });

  test("the code scroll position is keyed to the file only while the code preview shows a ready file", async () => {
    const app = await openUnit("use-file-preview-rendering");
    for (const id of ["wrapped", "scrolled", "large", "commenting"]) {
      expect({ id, code: probeCount(app, `use-file-preview-rendering-${id}:scrollKey:${TS_PATH}:code`) > 0 }).toEqual({ id, code: true });
    }
    for (const id of ["loading", "error", "stale"]) {
      expect({ id, code: probeCount(app, `use-file-preview-rendering-${id}:scrollKey:${HTML_PATH}:code`) }).toEqual({ id, code: 0 });
    }
    expect(probeCount(app, `use-file-preview-rendering-canvas:scrollKey:${HTML_PATH}:code`) > 0).toBe(true);
    expect(probeCount(app, `use-file-preview-rendering-edit:scrollKey:${TS_PATH}:code`)).toBe(0);
    expect(probeCount(app, "use-file-preview-rendering-json-tree:scrollKey:/workspace/openchamber/package.json:code")).toBe(0);
    expect(probeCount(app, `use-file-preview-rendering-markdown:scrollKey:${MD_PATH}:markdown`) > 0).toBe(true);
    expect(probeCount(app, `use-file-preview-rendering-wrapped:scrollKey:${TS_PATH}:markdown`)).toBe(0);
  });

  test("the code view restores its scroll position once it is laid out", async () => {
    const app = await openUnit("use-file-preview-rendering");
    await app.waitUntil(() => probeCount(app, `use-file-preview-rendering-wrapped:restore:${TS_PATH}:code`) > 0);
  });

  test("the preview is read only: typing changes nothing", async () => {
    const app = await openUnit("use-file-preview-rendering");
    const before = app.value("id:use-file-preview-rendering-plain");
    await app.type("id:use-file-preview-rendering-plain", "x");
    expect(app.value("id:use-file-preview-rendering-plain")).toBe(before);
  });
});
