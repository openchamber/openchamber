import { describe, expect, test } from "nsh/test";

import { TOOL_OUTPUT_FRAME } from "../../src/ui/tool-output-dialog.states";
import reactDark from "../../units/tool-output-dialog/react.dark.layout.json";
import reactLight from "../../units/tool-output-dialog/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const frame = { width: TOOL_OUTPUT_FRAME.width, height: TOOL_OUTPUT_FRAME.height };

describe("ToolOutputDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the output dialog has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("tool-output-dialog", { ...frame, colorScheme: scheme });
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("tool-output-dialog", frame);
    // React joins the title, the output and the hidden word of the cross, which NSH only names.
    expectReactTexts(app, reactLight.nodes);
  });

  test("the output dialog shows its title and output, and Escape closes it", async () => {
    const app = await openUnit("tool-output-dialog", frame);
    expect(app.texts()).toContain("Build output");
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "tool-output-text:open:false") === 1);
  });

  test("a shell call shows its command above the output", async () => {
    const app = await openUnit("tool-output-dialog-input", frame);
    expect(app.texts()).toContain("Command:");
    expect(app.shows("id:tool-output-input-input")).toBe(true);
  });

  test("a call without output says it completed with no output", async () => {
    const app = await openUnit("tool-output-dialog-empty", frame);
    expect(app.texts()).toContain("Command completed successfully");
    expect(app.texts()).toContain("No output was produced");
  });

  test("a gallery stops at its ends, steps with the arrows, the keys and the strip, and downloads the shown picture", async () => {
    const app = await openUnit("tool-output-dialog-image", frame);
    expect(app.texts()).toContain("home.png");
    await app.keyboard.press("left");
    expect(app.texts()).toContain("home.png");
    await app.press("id:tool-output-image-next");
    expect(app.texts()).toContain("settings.png");
    await app.keyboard.press("right");
    expect(app.texts()).toContain("settings.png");
    await app.keyboard.press("left");
    expect(app.texts()).toContain("home.png");
    await app.press("id:tool-output-image-strip-1");
    expect(app.texts()).toContain("settings.png");
    await app.press("id:tool-output-image-download");
    await app.waitUntil(() => probeCount(app, "tool-output-image:download:settings.png") === 1);
    await app.press("id:tool-output-image-close");
    await app.waitUntil(() => probeCount(app, "tool-output-image:open:false") === 1);
  });

  test("a picture that fails to load says so and offers to try again", async () => {
    const app = await openUnit("tool-output-dialog-image", frame);
    await app.failImages("data:image/png*");
    await app.waitFor("id:tool-output-image-failed");
    expect(app.texts()).toContain("Image couldn't load");
    expect(app.count("id:tool-output-image-loading")).toBe(0);
    await app.press("id:tool-output-image-retry");
    await app.waitFor("id:tool-output-image-failed");
  });

  test("Escape closes a gallery while the pointer shows a button's hint", async () => {
    const app = await openUnit("tool-output-dialog-image", frame);
    const before = app.texts().length;
    await app.hover("id:tool-output-image-download");
    await app.waitUntil(() => app.texts().length > before);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "tool-output-image:open:false") === 1);
  });

  test("a diagram with its source renders it at once, and closes", async () => {
    const app = await openUnit("tool-output-dialog-mermaid", frame);
    expect(app.count("id:tool-output-mermaid-loading")).toBe(0);
    expect(app.count("id:tool-output-mermaid-error")).toBe(0);
    await app.press("id:tool-output-mermaid-close");
    await app.waitUntil(() => probeCount(app, "tool-output-mermaid:open:false") === 1);
  });

  test("short JSON gets a box of its own height", async () => {
    const app = await openUnit("tool-output-dialog-json", frame);
    const rows = app.layout("id:tool-output-json-tree-body")?.height ?? 0;
    expect(rows).toBeGreaterThan(8 + 24 * 3);
    expect(rows).toBeLessThan(frame.height * 0.6);
    expect(app.layout("id:tool-output-json-scroll")?.height ?? 0).toBeLessThan(frame.height * 0.75);
  });

  test("long JSON stops at 70% of the window and keeps its folded rows when the window changes", async () => {
    const app = await openUnit("tool-output-dialog-long-json", { width: 1024, height: 1000 });
    expect(app.layout("id:tool-output-long-json-tree-body")?.height).toBe(700);
    expect(app.layout("id:tool-output-long-json-scroll")?.height).toBe(750);
    await app.press("id:tool-output-long-json-tree-collapse");
    expect(app.layout("id:tool-output-long-json-tree-body")?.height).toBe(32);
    await app.setViewport(1024, 1200);
    expect(app.layout("id:tool-output-long-json-tree-body")?.height).toBe(32);
    await app.press("id:tool-output-long-json-tree-expand");
    expect(app.layout("id:tool-output-long-json-tree-body")?.height).toBe(840);
  });

  test("a long text scrolls inside 75% of the window", async () => {
    const app = await openUnit("tool-output-dialog-long-text", { width: 1024, height: 1000 });
    expect(app.layout("id:tool-output-long-text-scroll")?.height).toBe(750);
  });
});
