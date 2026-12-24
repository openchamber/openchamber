import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import rendered from "../../harness/fixtures/markdown-mermaid.rendered.json";
import { markdownMermaidStates, mermaidCode, mermaidIncompleteCode, mermaidInvalidCode } from "../../src/ui/markdown-mermaid.states";
import interactions from "../../units/markdown-mermaid/interactions.json";
import reactDark from "../../units/markdown-mermaid/react.dark.layout.json";
import reactLight from "../../units/markdown-mermaid/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "markdown-mermaid";
const base = `${unit}-base`;
const viewport = `id:${base}-viewport`;
const artwork = `${viewport} >> role:image`;
const labels = {
  "zoom-in": "Zoom avant",
  "zoom-out": "Zoom arrière",
  reset: "Réinitialiser la vue",
  copy: "Copie",
  download: "Télécharger SVG",
};

async function openMermaid(params: Record<string, string> = {}) {
  const app = await openUnit(unit, { clock: {} }, params);
  await app.waitFor(`id:${base}-block`);
  return app;
}

async function play(app: App, id: string) {
  const scenario = interactions.find((candidate) => candidate.id === id);
  if (!scenario) throw new Error(`Unknown interaction: ${id}`);
  for (const step of scenario.steps) {
    if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("MarkdownMermaid", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every React state with the same height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(viewport);
      for (const { id } of markdownMermaidStates) {
        for (const part of [id, `${id}-frame`, `${id}-block`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expect(expected).toBeDefined();
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
      const texts = app.texts().map((text) => text.trim());
      for (const node of react.nodes) {
        if (node.text?.trim()) expect(texts).toContain(node.text.trim());
      }
    });
  }

  test("toolbar is separate from the diagram, appears on hover, and names each button", async () => {
    const app = await openMermaid();
    const toolbar = `id:${base}-toolbar`;
    const block = app.layout(`id:${base}-block`);
    const bar = app.layout(toolbar);
    expect(bar?.height).toBe(24);
    expect((bar?.y ?? -100) + 24).toBe(block?.y);
    expect(app.viewStyle(toolbar)?.opacity).toBe(0);
    for (const [action, label] of Object.entries(labels)) {
      const node = app.accessibility(`id:${base}-${action}`);
      expect(node?.role).toBe("button");
      expect(node?.name).toBe(label);
      expect(node?.disabled).not.toBe(true);
    }
    await play(app, "toolbar-hover");
    await app.waitUntil(() => app.viewStyle(toolbar)?.effectiveOpacity === 1);
    await app.hover(`id:${base}-zoom-in`);
    await app.waitUntil(() => app.texts().includes(labels["zoom-in"]));
    expect(probeCount(app, `${base}-preview`)).toBe(0);
  });

  for (const [action, factor] of [["zoom-in", 1.25], ["zoom-out", 0.8]] as const) {
    test(`${action} changes the scale by one step and leaves the preview closed`, async () => {
      const app = await openMermaid();
      const width = app.layout(artwork)?.width ?? 0;
      expect(width).toBeGreaterThan(0);
      await play(app, action);
      expect(Math.abs((app.layout(artwork)?.width ?? 0) - width * factor)).toBeLessThan(1.1);
      expect(probeCount(app, `${base}-preview`)).toBe(0);
    });
  }

  test("a theme change keeps the zoomed drawing and a drag pans without opening a preview", async () => {
    const app = await openMermaid();
    await play(app, "zoom-in");
    const zoomed = app.layout(artwork);
    await app.setColorScheme("dark");
    expect(app.layout(artwork)).toEqual(zoomed);
    await app.drag(viewport, { x: 32, y: 16 });
    expect(app.layout(artwork)?.x).toBe((zoomed?.x ?? 0) + 32);
    expect(probeCount(app, `${base}-preview`)).toBe(0);
    await app.clock?.runFor(400);
    await play(app, "preview");
    expect(probeCount(app, `${base}-preview`)).toBe(1);
  });

  test("Tab reveals the toolbar, Enter zooms, and Space resets", async () => {
    const app = await openMermaid();
    const width = app.layout(artwork)?.width;
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.viewStyle(`id:${base}-toolbar`)?.effectiveOpacity === 1);
    await app.keyboard.press("enter");
    expect(app.layout(artwork)?.width).toBeGreaterThan(width ?? 0);
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.layout(artwork)?.width).toBe(width);
    expect(probeCount(app, `${base}-preview`)).toBe(0);
  });

  test("pressing the drawing sends one popup with the original source and its ordinal", async () => {
    const app = await openMermaid();
    await play(app, "preview");
    expect(probeCount(app, `${base}-preview`)).toBe(1);
    expect(JSON.parse(app.storage()[`${base}-popup`])).toEqual({
      open: true,
      title: "Diagramme 1",
      content: "",
      metadata: { tool: "mermaid-preview", filename: "Diagramme 1" },
      mermaid: { source: mermaidCode, url: `data:text/plain;charset=utf-8,${encodeURIComponent(mermaidCode)}`, filename: "Diagramme 1" },
    });
  });

  test("SVG copy uses trimmed source, updates the accessible name, and clears after 2 seconds", async () => {
    const app = await openMermaid();
    await play(app, "copy-svg-source");
    await app.waitUntil(() => app.accessibility(`id:${base}-copy`)?.name === "Copié");
    expect(app.clipboard()).toBe(mermaidCode);
    await app.clock?.runFor(2000);
    expect(app.accessibility(`id:${base}-copy`)?.name).toBe(labels.copy);
    expect(probeCount(app, `${base}-preview`)).toBe(0);
  });

  test("ASCII mode paints and copies the same generated diagram with no SVG controls", async () => {
    const app = await openMermaid();
    await play(app, "copy-ascii");
    const copy = `id:${unit}-ascii-copy`;
    await app.waitUntil(() => app.accessibility(copy)?.name === "Copié");
    expect(app.texts()).toContain(rendered.asciiSequence);
    expect(app.clipboard()).toBe(rendered.asciiSequence);
    expect(app.count(viewport)).toBe(0);
    expect(app.count(`id:${base}-zoom-in`)).toBe(0);
    expect(app.count(`id:${base}-download`)).toBe(0);
  });

  test("a slotted copy button shows next to the RTL header and still copies the source", async () => {
    const app = await openMermaid();
    const rtl = `${unit}-rtl`;
    expect(app.count(`id:${rtl}-toolbar`)).toBe(0);
    expect(app.layout(`id:${rtl}-copy`)?.x).toBe(app.layout(`id:${rtl}-slot`)?.x);
    await play(app, "copy-from-slot");
    await app.waitUntil(() => app.accessibility(`id:${rtl}-copy`)?.name === "Copié");
    expect(app.clipboard()).toBe(mermaidCode);
  });

  test("download delivers one SVG with resolved theme colors and full geometry", async () => {
    const app = await openMermaid();
    const preview = app.layout(artwork)?.width;
    await play(app, "zoom-in");
    await play(app, "download-svg");
    expect(probeCount(app, `${base}-download`)).toBe(1);
    const payload = JSON.parse(app.storage()[`${base}-file`]);
    expect(payload.filename).toBe("diagram.svg");
    expect(payload.svg).toContain('viewBox="0 0 248 116.9');
    expect(payload.svg).not.toContain("var(--surface-foreground)");
    expect(app.layout(artwork)?.width).toBeGreaterThan(preview ?? 0);
  });

  test("incomplete, invalid and empty diagrams use the source fallback; export is inert", async () => {
    const app = await openMermaid();
    expect(app.texts()).toContain(mermaidIncompleteCode);
    expect(app.texts()).toContain(mermaidInvalidCode);
    expect(app.count(`id:${unit}-invalid-toolbar`)).toBe(0);
    expect(app.layout(`id:${unit}-empty-block`)?.height).toBe(18);
    expect(app.count(`id:${unit}-export-toolbar`)).toBe(0);
    expect(app.count(`id:${unit}-export-viewport`)).toBe(1);
    await play(app, "inert-preview");
    expect(probeCount(app, `${unit}-export-preview`)).toBe(0);
    expect(probeCount(app, `${unit}-empty-preview`)).toBe(0);
  });

  test("a pending renderer leaves source and copy available, then draws the SVG when it loads", async () => {
    const app = await openMermaid({ loading: "true" });
    expect(app.count(viewport)).toBe(0);
    expect(app.texts()).toContain(mermaidCode);
    expect(app.count(`id:${base}-copy`)).toBe(1);
    await app.waitFor(viewport);
    expect(app.count(`id:${base}-zoom-in`)).toBe(1);
  });
});
