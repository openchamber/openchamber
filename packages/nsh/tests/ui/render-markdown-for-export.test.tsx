import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { TextViewBlock } from "nsh/base";

import { MARKDOWN_EXPORT_RESULTS_KEY } from "../../harness/fixtures/render-markdown-for-export";
import type { MarkdownExport } from "../../src/ui/render-markdown-for-export";
import {
  codeSource, mermaidSource, openUiSource, renderMarkdownForExportStates,
} from "../../src/ui/render-markdown-for-export.states";
import reactDark from "../../units/render-markdown-for-export/react.dark.layout.json";
import reactLight from "../../units/render-markdown-for-export/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ExportLayout = {
  nodes: readonly { testID: string; bounds: { height: number }; background: string | null; text?: string }[];
};

const layouts: readonly ["light" | "dark", ExportLayout][] = [["light", reactLight], ["dark", reactDark]];

function codeBlocks(result: MarkdownExport) {
  return result.document.blocks.filter((block): block is Extract<TextViewBlock, { type: "codeBlock" }> => block.type === "codeBlock");
}

describe("renderMarkdownForExport", () => {
  for (const [scheme, reference] of layouts) {
    test(`draws the exported text in every frame, ${scheme}`, async () => {
      const app = await openUnit("render-markdown-for-export", { colorScheme: scheme });
      await app.waitUntil(() => app.count("id:render-markdown-for-export-rtl") === 1);
      for (const { id } of renderMarkdownForExportStates) {
        for (const testID of [id, `${id}-frame`]) {
          const expected = reference.nodes.find((node) => node.testID === testID);
          if (!expected) throw new Error(`React layout is missing ${testID}`);
          expect(app.count(`id:${testID}`)).toBe(1);
          expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: expected.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: expected.background,
          });
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
      }
    });
  }

  test("returns semantic, media-safe documents for copies and images", async () => {
    const app = await openUnit("render-markdown-for-export", {}, { reportMarkdownExport: "true" });
    await app.waitUntil(() => app.storage()[MARKDOWN_EXPORT_RESULTS_KEY] !== undefined);
    const exports: MarkdownExport[] = JSON.parse(app.storage()[MARKDOWN_EXPORT_RESULTS_KEY]);
    const byId = (name: string) => {
      const index = renderMarkdownForExportStates.findIndex(({ id }) => id === `render-markdown-for-export-${name}`);
      return exports[index];
    };

    expect(byId("copy").text).toBe("First bold part. Docs Unsafe");
    const first = byId("copy").document.blocks[0];
    expect(first.type).toBe("paragraph");
    if (first.type !== "paragraph") throw new Error("Missing copied paragraph");
    expect(first.content.filter((node) => node.type !== "text")).toMatchObject([
      { type: "strong", content: [{ type: "text", text: "bold" }] },
      { type: "link", url: "https://example.com", content: [{ type: "text", text: "Docs" }] },
    ]);
    expect(byId("empty").text).toBe("");
    expect(byId("empty").document.blocks).toEqual([]);
    for (const purpose of ["copy", "image"]) {
      const tilde = byId(`${purpose}-tilde`);
      expect(tilde.text).toBe("~literal~ and deleted");
      const paragraph = tilde.document.blocks[0];
      expect(paragraph.type).toBe("paragraph");
      if (paragraph.type !== "paragraph") throw new Error("Missing tilde paragraph");
      expect(paragraph.content.filter((node) => node.type === "strikethrough")).toMatchObject([
        { type: "strikethrough", content: [{ type: "text", text: "deleted" }] },
      ]);

      const media = byId(`${purpose}-media`);
      expect(media.text).toBe("Remote\nLocal\nVideo\n\nclip.mp4");
      expect(media.document.blocks).toEqual([["Remote", "\n", "Local", "\n", "Video"], ["clip.mp4"]].map((texts) => ({
        type: "paragraph", content: texts.map((text) => ({ type: "text", text })),
      })));
      expect(JSON.stringify(media)).not.toContain("oc_url_token");
      expect(JSON.stringify(media)).not.toContain("oc_client_token");
    }

    const narrow = byId("narrow");
    expect(narrow.text).toBe("Le document conserve\n\nles mots de la réponse\n\nquand la colonne\n\ndevient plus étroite.");
    const [narrowParagraph] = narrow.document.blocks;
    if (narrowParagraph.type !== "paragraph") throw new Error("Missing narrow paragraph");
    expect(narrowParagraph.content.filter((node) => node.type === "break")).toHaveLength(3);

    expect(codeBlocks(byId("mermaid-copy"))).toMatchObject([{ language: "mermaid", code: mermaidSource }]);
    expect(byId("mermaid-copy").text).toBe(mermaidSource);
    expect(codeBlocks(byId("mermaid-image"))).toMatchObject([{ language: "mermaid", code: mermaidSource }]);
    const image = byId("image-code");
    const [typescript, javascript, empty] = codeBlocks(image);
    expect(codeBlocks(image)).toHaveLength(3);
    for (const [block, language] of [[typescript, "typescript"], [javascript, "javascript"]] as const) {
      expect(block).toMatchObject({
        language, code: codeSource,
        content: [{ type: "textStyle", color: "currentColor", content: [{ type: "text", text: codeSource }] }],
      });
    }
    expect(empty.code).toBe("");
    expect(image.syntaxStyle).toBe("--md-syntax-string: currentColor");
    expect(image.width).toBe(360);

    expect(codeBlocks(byId("openui-copy"))).toMatchObject([{ language: "openui-lang", code: openUiSource }]);
    expect(codeBlocks(byId("openui-copy"))[0].content).toEqual([{ type: "text", text: openUiSource }]);
    expect(codeBlocks(byId("openui-prompt"))).toMatchObject([{ code: openUiSource }]);
    expect(byId("openui-reply").document.blocks).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "Hello block" }] },
    ]);

    const [longCode, unavailableUiBlock, nestedMedia, diagram] = exports.slice(renderMarkdownForExportStates.length);
    expect(codeBlocks(longCode)[0].code).toBe("plain fallback\n".repeat(1201).trimEnd());
    expect(codeBlocks(longCode)[0].content).toEqual([{ type: "text", text: codeBlocks(longCode)[0].code }]);
    expect(unavailableUiBlock.width).toBe(720);
    expect(codeBlocks(unavailableUiBlock)).toMatchObject([{ language: "openui-lang", code: openUiSource }]);
    expect(nestedMedia.document.blocks).toMatchObject([
      { type: "paragraph", content: [{ type: "text", text: "Nested" }] },
    ]);
    expect(JSON.stringify(nestedMedia)).not.toContain("oc_url_token");
    expect(diagram.document.blocks).toMatchObject([
      { type: "paragraph", content: [{ type: "text", text: "Start to End" }] },
    ]);
  });
});
