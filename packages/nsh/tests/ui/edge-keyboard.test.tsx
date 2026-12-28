import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

type Edge = { unit: string; state: string; edge: string; by?: { x?: number; y?: number } };

const edges: Edge[] = [
  { unit: "context-panel", state: "", edge: "context-panel-browser-resize" },
  { unit: "context-panel", state: "", edge: "context-panel-side-resize" },
  { unit: "context-panel", state: "", edge: "context-panel-bottom-resize", by: { y: 20 } },
  { unit: "sidebar", state: "", edge: "sidebar-open-resize" },
  { unit: "editor-tree-column", state: "", edge: "editor-tree-column-left-grip" },
  { unit: "column-resize-handle", state: "", edge: "handle-name" },
  { unit: "diff-view-tree", state: "", edge: "tree-resize" },
  { unit: "resizable-sidebar-column", state: "", edge: "column-ltr-grip" },
  { unit: "source-board-view", state: "source-board-view-split", edge: "source-board-view-split-resize" },
  { unit: "walkthrough-view", state: "wide", edge: "walkthrough-view-resize" },
  { unit: "vs-code-layout", state: "vs-code-layout-expanded", edge: "vs-code-layout-expanded-resize" },
  { unit: "textarea", state: "", edge: "textarea-empty-resize", by: { y: 20 } },
];

const start = (platform: "macos" | "windows", edge: Edge, holder = "field") => open("./edge-keyboard-app.tsx", {
  platform, width: 1280, height: 4000, host: { params: { unit: edge.unit, state: edge.state, holder } },
});

async function keeps(app: App, edge: Edge, typed: () => string | undefined) {
  await app.drag(`id:${edge.edge}`, edge.by ?? { x: 20 });
  await app.keyboard.press("b");
  expect(typed()).toBe("ab");
  await app.press(`id:${edge.edge}`);
  await app.keyboard.press("c");
  expect(typed()).toBe("abc");
}

describe("the edge of a panel leaves the keyboard where it was", () => {
  for (const platform of ["macos", "windows"] as const) {
    for (const edge of edges) {
      test(`${edge.edge} on ${platform}`, async () => {
        const app = await start(platform, edge);
        await app.press("id:window");
        await app.type("id:field", "a");
        await keeps(app, edge, () => app.value("id:field"));
      });
    }
  }

  test("the message field goes on", async () => {
    const app = await start("macos", edges[0], "message");
    await app.press("id:window");
    await app.type("id:composer-input", "a");
    await keeps(app, edges[0], () => app.value("id:composer-input"));
  });

  test("the terminal goes on", async () => {
    const app = await start("macos", edges[0], "terminal");
    await app.press("id:terminal-screen");
    await app.keyboard.press("a");
    await keeps(app, edges[0], () => app.texts().find((text) => text.startsWith("terminal "))?.slice(9));
  });

  test("the editor goes on", async () => {
    const app = await start("macos", edges[0], "editor");
    await app.press("id:window");
    await app.type("label:Source", "a");
    await keeps(app, edges[0], () => app.texts().find((text) => text.startsWith("code "))?.slice(5));
  });
});
