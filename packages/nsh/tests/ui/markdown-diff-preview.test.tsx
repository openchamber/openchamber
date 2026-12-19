import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { prepareMarkdownDiffPatch } from "../../src/ui/markdown-diff-preview";
import { markdownDiffPreviewStates } from "../../src/ui/markdown-diff-preview.states";
import reactDark from "../../units/markdown-diff-preview/react.dark.layout.json";
import reactLight from "../../units/markdown-diff-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const stateID = (name: string) => `markdown-diff-preview-${name}`;

describe("MarkdownDiffPreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each state and rendered part has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-diff-preview", { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      const texts = app.texts();
      for (const { id, props: { entries } } of markdownDiffPreviewStates) {
        const ids = [id];
        if (entries?.length && entries.every((entry) => entry.renderMode === "diff")) {
          entries.forEach(({ title }, index) => {
            const entryID = `${id}-entry-${index + 1}`;
            ids.push(entryID);
            if (title !== "Diff") ids.push(`${entryID}-title`);
          });
        } else {
          ids.push(`${id}-fallback`);
        }
        for (const part of ids) {
          const reference = nodes.filter((node) => node.testID === part);
          expect({ part, referenceCount: reference.length }).toEqual({ part, referenceCount: 1 });
          const [expected] = reference;
          const selector = `id:${part}`;
          expectReactBox({ id: expected?.testID, part, count: app.count(selector), height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: expected?.testID, part, count: 1, height: expected.bounds.height, fill: expected.background });
          if (expected.text) expect(texts).toContain(expected.text);
        }
      }
    });
  }

  test("shows named files and unified changes without file actions or a synthetic snippet title", async () => {
    const app = await openUnit("markdown-diff-preview");
    const file = stateID("file");
    const snippet = stateID("snippet");
    const multiple = stateID("multiple");
    expect(app.count(`id:${file}-entry-1-title >> text:src/example.ts`)).toBe(1);
    expect(app.count(`id:${file}-entry-1 >> text:/const old = 1;/`)).toBe(1);
    expect(app.count(`id:${file}-entry-1 >> text:/const next = 2;/`)).toBe(1);
    expect(app.count(`id:${file}-entry-1 >> text:/^--- a/`)).toBe(0);
    expect(app.count(`id:${snippet}-entry-1`)).toBe(1);
    expect(app.count(`id:${snippet}-entry-1-title`)).toBe(0);
    expect(app.count(`id:${snippet}-fallback`)).toBe(0);
    expect(app.count(`id:${multiple}-entry-1-title >> text:src/example.ts`)).toBe(1);
    expect(app.count(`id:${multiple}-entry-2-title >> text:src/second.ts`)).toBe(1);
    expect(app.count(`id:${multiple}-entry-2 >> text:/return true;/`)).toBe(1);
    expect(app.count("id:fixture >> role:button")).toBe(0);
    expect(app.count("id:fixture >> role:link")).toBe(0);
  });

  test("keeps source text for unparsed and mixed patches, with only oversized text clipped", async () => {
    const app = await openUnit("markdown-diff-preview");
    const texts = app.texts();
    for (const name of ["malformed", "mixed", "empty", "oversized"]) {
      const id = stateID(name);
      expect(app.count(`id:${id}-entry-1`)).toBe(0);
      expect(app.count(`id:${id}-fallback`)).toBe(1);
    }
    for (const name of ["malformed", "mixed"]) {
      const state = markdownDiffPreviewStates.find(({ id }) => id === stateID(name));
      if (!state) throw new Error(`Missing ${name} fixture`);
      expect(texts).toContain(state.props.source);
    }
    const oversized = markdownDiffPreviewStates.find(({ id }) => id === stateID("oversized"));
    if (!oversized) throw new Error("Missing oversized fixture");
    expect(texts).toContain(`${oversized.props.source.trimEnd()}\n…`);
    expect(texts).not.toContain(oversized.props.source);
  });

  test("prepares headerless snippets with separate line counts and preserves other source bytes", () => {
    const snippet = " context\r\n-old\r\n+new\r\n+another";
    expect(prepareMarkdownDiffPatch(snippet)).toBe(`@@ -1,2 +1,3 @@\n${snippet}`);
    expect(prepareMarkdownDiffPatch("-old\n+new\n")).toBe("-old\n+new\n");
    const named = "--- a/example\r\n+++ b/example\r\n@@ -1 +1 @@\r\n-old\r\n+new";
    expect(prepareMarkdownDiffPatch(named)).toBe(named);
  });
});
