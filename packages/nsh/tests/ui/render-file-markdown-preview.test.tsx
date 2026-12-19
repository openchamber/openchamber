import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { renderFileMarkdownPreviewStates } from "../../src/ui/render-file-markdown-preview.states";
import reactDark from "../../units/render-file-markdown-preview/react.dark.layout.json";
import reactLight from "../../units/render-file-markdown-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...renderFileMarkdownPreviewStates];

describe("renderFileMarkdownPreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("render-file-markdown-preview", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("nothing is drawn without a selected file", async () => {
    const app = await openUnit("render-file-markdown-preview");
    expect(app.count("id:render-file-markdown-preview-none")).toBe(0);
  });

  test("a file over 500 KB warns that the preview may be limited, a small one does not", async () => {
    const app = await openUnit("render-file-markdown-preview");
    expect(app.shows("id:render-file-markdown-preview-large-large-warning")).toBe(true);
    expect(app.texts().some((text) => /^This file is large \(\d+KB\)\. Preview may be limited\.$/.test(text))).toBe(true);
    expect(app.count("id:render-file-markdown-preview-base-large-warning")).toBe(0);
  });
});
