import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { renderFileMarkdownPreviewStates } from "../../src/ui/render-file-markdown-preview.states";
import { markdownClasses } from "../../src/ui/markdown-classes";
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

  test("a file's heading is larger on a phone than on a computer", async () => {
    const title = "id:render-file-markdown-preview-rtl >> text:دليل الإصدار";
    const desktop = await openUnit("render-file-markdown-preview");
    expect(desktop.spanStyle(title).fontSize).toBe(20);
    const phone = await openUnit("render-file-markdown-preview", {}, { layout: "phone" });
    expect(phone.spanStyle(title).fontSize).toBe(Math.fround(22.8576));
  });

  test("only a file preview on a phone scales every heading level from React's 16 px body", () => {
    const sizes = (phone: boolean, filePreview: boolean) => {
      const classes = markdownClasses("assistant", phone, undefined, filePreview);
      return [classes.heading1, classes.heading2, classes.heading3, classes.heading4, classes.heading5, classes.heading6]
        .map((name) => {
          const [, size, unit] = /text-\[([\d.]+)(px|rem)\]/.exec(name ?? "") ?? [];
          return Number(size) * (unit === "rem" ? 16 : 1);
        });
    };
    expect(sizes(true, true)).toEqual([22.8576, 20.5712, 18.2864, 16, 16, 16]);
    for (const [phone, filePreview] of [[true, false], [false, true], [false, false]] as const) {
      expect(sizes(phone, filePreview)).toEqual([20, 18, 16, 14, 14, 14]);
    }
  });
});
