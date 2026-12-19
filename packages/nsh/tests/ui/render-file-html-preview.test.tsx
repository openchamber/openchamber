import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { renderFileHtmlPreviewStates } from "../../src/ui/render-file-html-preview.states";
import reactDark from "../../units/render-file-html-preview/react.dark.layout.json";
import reactLight from "../../units/render-file-html-preview/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("renderFileHtmlPreview", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("render-file-html-preview", { colorScheme: scheme });
      for (const { id } of renderFileHtmlPreviewStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("render-file-html-preview");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("loading and error show their text; a ready document shows a page named by React's title", async () => {
    const app = await openUnit("render-file-html-preview");
    expect(app.texts()).toContain("Loading...");
    expect(app.texts()).toContain("Not found.");
    expect(app.count("id:render-file-html-preview-document-page")).toBe(1);
    expect(app.count("id:render-file-html-preview-loading-page")).toBe(0);
  });
});
