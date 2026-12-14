import { describe, expect, test } from "nsh/test";

import { renderFileViewerStates } from "../../src/ui/render-file-viewer.states";
import reactDark from "../../units/render-file-viewer/react.dark.layout.json";
import reactLight from "../../units/render-file-viewer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

describe("renderFileViewer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`fills each frame and matches the slot and viewport boxes in ${scheme}`, async () => {
      const app = await openUnit("render-file-viewer", { colorScheme: scheme });
      for (const { id, hasFile } of renderFileViewerStates) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-preview`)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-toolbar`)).toBe(hasFile);
        expect(app.count(`id:${id}-toolbar`)).toBe(hasFile ? 1 : 0);
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("shows the supplied slots in order and leaves the rest of the height to the preview", async () => {
    const app = await openUnit("render-file-viewer");
    const id = "render-file-viewer-rtl";
    const parts = ["discard", "toolbar", "comments", "notice", "preview"];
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
    expect(texts).toContain("Aperçu indisponible");
    expect(texts).not.toContain("hidden.txt");
  });

  test("scrolls through the viewport ref and clears it when the viewer closes", async () => {
    const app = await openUnit("render-file-viewer");
    const id = "render-file-viewer-large";
    await app.waitUntil(() => probeCount(app, `${id}:attached`) === 1);
    const toolbar = app.layout(`id:${id}-toolbar`);
    const firstRow = `id:${id}-row-0`;
    const top = app.layout(firstRow)!.y;
    await app.host.send("render-file-viewer:scroll", 24);
    await app.waitUntil(() => app.layout(firstRow)?.y === top - 24);
    await app.scroll(`id:${id}-preview`, -24);
    await app.waitUntil(() => app.layout(firstRow)?.y === top);
    expect(app.layout(`id:${id}-toolbar`)).toEqual(toolbar);
    expect(probeCount(app, `${id}:attached`)).toBe(1);
    expect(probeCount(app, `${id}:detached`)).toBe(0);
    await app.host.send("render-file-viewer:close");
    await app.waitUntil(() => probeCount(app, `${id}:detached`) === 1);
    expect(app.count(`id:${id}`)).toBe(0);
  });
});
