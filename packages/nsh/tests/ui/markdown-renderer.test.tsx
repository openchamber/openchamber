import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownRendererPendingStates, markdownRendererReadyText, markdownRendererStates } from "../../src/ui/markdown-renderer.states";
import reactDark from "../../units/markdown-renderer/react.dark.layout.json";
import reactLight from "../../units/markdown-renderer/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...markdownRendererPendingStates, ...markdownRendererStates];

describe("MarkdownRenderer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-renderer", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(`text:${markdownRendererReadyText}`));
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        if (isEmptyInBoth(app, id, expected)) continue;
        const actual = app.layout(`id:${id}`);
        expect(actual).not.toBeNull();
        expectReactBox({ id, height: actual?.height, width: actual?.width, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, width: expected.bounds.width, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-renderer");
    await app.waitUntil(() => app.shows(`text:${markdownRendererReadyText}`));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("keeps the first renderer mounted when content changes after a cold load", async () => {
    const app = await openUnit("markdown-renderer", {}, { lifecycle: "load" });
    expect(probeCount(app, "load")).toBe(0);
    await app.host.send("markdown-renderer:show");
    await app.waitUntil(() => probeCount(app, "load") === 1);
    expect(app.texts()).toEqual([]);
    await app.host.send("markdown-renderer:load");
    await app.waitUntil(() => app.shows("text:First preview."));
    await app.host.send("markdown-renderer:edit");
    await app.waitUntil(() => app.shows("text:Second preview."));
    expect(app.shows("text:First preview.")).toBe(false);
    expect(probeCount(app, "load")).toBe(1);
    expect(probeCount(app, "mount")).toBe(1);
  });

  test("reports a failed native load to the enclosing boundary", async () => {
    const app = await openUnit("markdown-renderer", {}, { lifecycle: "error" });
    await app.host.send("markdown-renderer:show");
    expect(app.texts()).toEqual([]);
    await app.host.send("markdown-renderer:load");
    await app.waitUntil(() => app.shows("id:markdown-renderer-load-error"));
    expect(probeCount(app, "load")).toBe(1);
    expect(probeCount(app, "mount")).toBe(0);
  });

  test("mobile pending fallback shows source verbatim; desktop and MarkdownContent remain blank", async () => {
    const app = await openUnit("markdown-renderer");
    expect(app.texts()).toContain("**Pending**\nSecond line.");
    expect(app.texts()).toContain("Préparation de l’aperçu.");
    expect(app.texts()).not.toContain("Hidden until ready.");
    expect(app.texts()).not.toContain("Still hidden on mobile.");
    expect(app.texts()).not.toContain("Preview waits for the renderer.");
  });

  test("the lifecycle controls keep editing and completion unavailable until the renderer is requested", async () => {
    const app = await openUnit("markdown-renderer", {}, { state: "cold-load" });
    expect(app.enabled("id:markdown-resolve")).toBe(false);
    expect(app.enabled("id:markdown-edit")).toBe(false);
    expect(app.accessibility("id:markdown-show")?.label).toBe("Show");
    await app.press("id:markdown-show");
    expect(app.enabled("id:markdown-resolve")).toBe(true);
    expect(app.shows("text:First preview.")).toBe(false);
    await app.press("id:markdown-resolve");
    await app.waitUntil(() => app.shows("text:First preview."));
    await app.press("id:markdown-edit");
    expect(app.shows("text:Second preview.")).toBe(true);
    expect(app.shows("text:First preview.")).toBe(false);
  });
});
