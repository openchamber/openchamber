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

  test("a gallery steps through its images with the arrows and the keys, and downloads the shown one", async () => {
    const app = await openUnit("tool-output-dialog-image", frame);
    expect(app.texts()).toContain("home.png");
    await app.press("id:tool-output-image-next");
    expect(app.texts()).toContain("settings.png");
    await app.keyboard.press("right");
    expect(app.texts()).toContain("home.png");
    await app.press("id:tool-output-image-previous");
    expect(app.texts()).toContain("settings.png");
    await app.press("id:tool-output-image-download");
    await app.waitUntil(() => probeCount(app, "tool-output-image:download:settings.png") === 1);
    await app.press("id:tool-output-image-close");
    await app.waitUntil(() => probeCount(app, "tool-output-image:open:false") === 1);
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
});
