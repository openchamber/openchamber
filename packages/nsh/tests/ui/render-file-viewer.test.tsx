import { describe, expect, test } from "nsh/test";

import { renderFileViewerStates, renderFileViewerText } from "../../src/ui/render-file-viewer.states";
import reactDark from "../../units/render-file-viewer/react.dark.layout.json";
import reactLight from "../../units/render-file-viewer/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const GUTTER = 6;

describe("renderFileViewer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`fills each frame and matches the slot and viewport boxes in ${scheme}`, async () => {
      const app = await openUnit("render-file-viewer", { colorScheme: scheme });
      for (const { id, hasFile } of renderFileViewerStates) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-content`)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-toolbar`)).toBe(hasFile);
        expect(app.count(`id:${id}-toolbar`)).toBe(hasFile ? 1 : 0);
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("shows the supplied slots in order and leaves the rest of the height to the content", async () => {
    const app = await openUnit("render-file-viewer");
    const id = "render-file-viewer-rtl";
    const parts = ["toolbar", "comment-panel", "notice", "content"];
    let y = app.layout(`id:${id}`)!.y;
    for (const part of parts) {
      const box = app.layout(`id:${id}-${part}`)!;
      expect(box.y).toBe(y);
      y += box.height;
    }
    const viewer = app.layout(`id:${id}`)!;
    expect(y).toBe(viewer.y + viewer.height);
  });

  test("shows the reference text and omits the toolbar contents when there is no file", async () => {
    const app = await openUnit("render-file-viewer");
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text: string | null }) => node.text)).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts.filter((text) => text === renderFileViewerText.toolbar).length).toBe(renderFileViewerStates.filter((state) => state.hasFile).length);
  });

  test("bounds the content to the height left over and keeps the scroll bar's gutter at its end, since each file scrolls itself", async () => {
    const app = await openUnit("render-file-viewer");
    for (const { id, direction } of renderFileViewerStates) {
      const viewer = app.layout(`id:${id}`)!;
      const content = app.layout(`id:${id}-content`)!;
      const file = app.layout(`id:${id}-file`)!;
      expect({ id, bottom: content.y + content.height }).toEqual({ id, bottom: viewer.y + viewer.height });
      expect({ id, y: file.y, height: file.height }).toEqual({ id, y: content.y, height: content.height });
      expect({ id, width: file.width }).toEqual({ id, width: content.width - GUTTER });
      expect({ id, start: direction === "rtl" ? file.x - content.x : file.x }).toEqual({ id, start: direction === "rtl" ? GUTTER : content.x });
    }
  });
});
