import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownDiffStates } from "../../src/ui/markdown-diff.states";
import reactDark from "../../units/markdown-diff/react.dark.layout.json";
import reactLight from "../../units/markdown-diff/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = Object.values(markdownDiffStates);

async function openSettled(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit("markdown-diff", { colorScheme });
  for (const { id, preview } of states) {
    if (preview === "rich") await app.waitFor(`id:${id}-preview-entry-1`);
    if (preview === "invalid") await app.waitFor(`id:${id}-preview-fallback`);
  }
  return app;
}

describe("MarkdownDiff", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches each reference state's height, fill, and texts in ${scheme}`, async () => {
      const app = await openSettled(scheme);
      for (const { id, preview } of states) {
        const contentID = preview === "rich" ? `${id}-preview-file-1`
          : preview === "invalid" ? `${id}-preview`
            : `${id}-plain`;
        for (const testID of [`${id}-frame`, id, contentID]) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === testID)).toBe(true);
        }
      }

      const texts = app.texts();
      const { narrow } = markdownDiffStates;
      for (const node of react.nodes) {
        const selector = `id:${node.testID?.replace("-preview-file-", "-preview-entry-").replace(/-preview$/, "-preview-fallback")}`;
        const height = app.layout(selector)?.height ?? 0;
        if (node.testID?.startsWith(narrow.id)) {
          expect({ id: node.testID, wraps: height > 34, room: height % 18 }).toEqual({
            id: node.testID, wraps: true, room: node.bounds.height % 18,
          });
        } else expectReactBox({ id: node.testID, height }, { id: node.testID, height: node.bounds.height });
        expectReactBox({ id: node.testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
        if (node.text) expect(texts).toContain(node.text);
      }
    });
  }

  test("renders changes, snippets, and both files without copy or file controls", async () => {
    const app = await openSettled();
    const { rich, snippet, multiFile } = markdownDiffStates;
    expect(app.texts()).toContain("src/example.ts");
    expect(app.texts()).toContain("src/second.ts");
    for (const [id, lines] of [
      [rich.id, ["const old = 1;", "const next = 2;"]],
      [snippet.id, ["old", "new"]],
      [multiFile.id, ["const second = 2;"]],
    ] as const) {
      expect(app.count(`id:${id}-plain`)).toBe(0);
      for (const line of lines) {
        expect(app.count(`id:${id} >> text:${line}`)).toBeGreaterThan(0);
      }
    }
    expect(app.count(`id:${multiFile.id}-preview-entry-2`)).toBe(1);
    expect(app.count(`id:${snippet.id}-preview-entry-1-title`)).toBe(0);
    expect(app.count("id:fixture >> role:button")).toBe(0);
    expect(app.count("id:fixture >> role:link")).toBe(0);
  });

  test("keeps streaming and malformed source literal and bounds oversized previews", async () => {
    const app = await openSettled();
    const { streaming, invalid, empty, oversizedCharacters, oversizedLines } = markdownDiffStates;
    const texts = app.texts();
    expect(texts).toContain(streaming.props.source);
    expect(texts).toContain(invalid.props.source);
    expect(texts).toContain("+new\n…");
    expect(texts).toContain("+next\n…");
    expect(texts).not.toContain(oversizedCharacters.props.source);
    expect(texts).not.toContain(oversizedLines.props.source);
    expect(app.layout(`id:${empty.id}-preview-fallback`)?.height).toBe(16);
    for (const { id } of [streaming, invalid, empty, oversizedCharacters, oversizedLines]) {
      expect(app.count(`id:${id}-preview-entry-1`)).toBe(0);
    }
  });

  test("shows the full original patch while the preview loads and after a load failure", async () => {
    const { id, props } = markdownDiffStates.loading;
    const pending = await openSettled();
    expect(pending.texts()).toContain(props.source);
    expect(pending.count(`id:${id}-plain`)).toBe(1);

    const failed = await openUnit("markdown-diff", {}, { case: "failed-load" });
    await failed.waitUntil(() => probeCount(failed, "preview-load-failed") === 1);
    expect(failed.texts()).toContain(props.source);
    expect(failed.count(`id:${id}-plain`)).toBe(1);
    expect(failed.count(`id:${id}-preview-entry-1`)).toBe(0);
  });
});
