import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";

import { diffPreviewStates, writePreviewStates } from "../../src/ui/chat-diff-preview.states";
import reactDark from "../../units/chat-diff-preview/react.dark.layout.json";
import reactLight from "../../units/chat-diff-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  textBounds: object | null;
};

const states = [...diffPreviewStates, ...writePreviewStates.filter(({ nativeOnly }) => !nativeOnly)];

function premultipliedFill(color: string | null) {
  if (!color) return null;
  const alpha = color.length === 9 ? Number.parseInt(color.slice(7, 9), 16) : 255;
  if (alpha === 0) return null;
  return [1, 3, 5].map((at) => Math.round(Number.parseInt(color.slice(at, at + 2), 16) * alpha / 255)).concat(alpha);
}

describe("chat diff and write previews", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit("chat-diff-preview", { colorScheme: scheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      const texts = app.texts();
      for (const { id } of states) {
        expect(nodes.some((node) => node.testID === id)).toBe(true);
      }
      expect(nodes.some((node) => node.textBounds !== null)).toBe(true);
      for (const node of nodes) {
        const selector = `id:${node.testID}`;
        expectReactBox({
          id: node.testID,
          height: app.layout(selector)?.height,
          fill: premultipliedFill(app.viewStyle(selector)?.backgroundColor ?? null),
        }, {
          id: node.testID, height: node.bounds.height, fill: premultipliedFill(node.background),
        });
        if (node.text && node.textBounds) expect(texts).toContain(node.text);
      }
    });
  }

  test("keeps the chunk headings and old and new line numbers in order", async () => {
    const app = await openUnit("chat-diff-preview");
    const first = "id:chat-diff-preview-base-hunk-1";
    const second = "id:chat-diff-preview-base-hunk-2";
    expect(app.count(`${first} >> text:config.txt (line 7)`)).toBe(1);
    expect(app.count(`${second} >> text:config.txt (line 18)`)).toBe(1);
    expect(app.count(`${first}-row-1-number >> text:11`)).toBe(1);
    expect(app.count(`${first}-row-2-number >> text:8`)).toBe(1);
    expect(app.count(`${first}-row-3-number >> text:12`)).toBe(1);
    expect(app.count(`${second}-row-1-number >> text:18`)).toBe(1);
    expect(app.count(`${second}-row-2-code >> text:On`)).toBe(1);
    expect(app.texts()).toContain("notes.txt (line 0)");
    expect(app.texts()).toContain("file (line 3)");
    expect(app.count("id:chat-diff-preview-path-fallback-hunk-1-row-1-number >> text:0")).toBe(0);
    expect(app.layout("id:chat-diff-preview-empty")?.height).toBe(4);
  });

  test("shows highlighted text literally and keeps empty and trailing write rows", async () => {
    const app = await openUnit("chat-diff-preview");
    expect(app.texts()).toContain("// <draft> & review");
    expect(app.spanStyle(`id:chat-diff-preview-write-highlighted-row-1-code >> text:${literal("// <draft> & review")}`)).toMatchObject({
      fontSize: 12,
      lineHeight: 18,
    });
    expect(app.texts()).toContain("New file (line 1)");
    expect(app.count("id:chat-diff-preview-write-empty-row-1-number >> text:1")).toBe(1);
    expect(app.texts()).toContain("configuration notes.txt (lines 1-4)");
    expect(app.count("id:chat-diff-preview-write-narrow-row-4-number >> text:4")).toBe(1);
    expect(app.count("role:button")).toBe(0);
  });

  test("shows carried or fallback text and reserves room for hidden loading lines", async () => {
    const regular = await openUnit("chat-diff-preview");
    const loading = "id:chat-diff-preview-write-loading-row-1";
    expect(regular.layout(loading)?.height).toBe(22);
    expect(regular.accessibility("label:Pending write")).toBeNull();
    expect(regular.texts()).toContain("Text remains available when highlighting fails");

    const app = await openUnit("chat-diff-preview", {}, { case: "highlighting" });
    expect(app.texts()).toContain("// carried <draft>");
    expect(app.accessibility("label:new line waiting")).toBeNull();
    expect(app.layout("id:chat-diff-preview-write-carried-row-2")?.height).toBe(22);
  });
});
