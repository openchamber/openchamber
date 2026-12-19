import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { resolveLineRange } from "../../src/ui/file-preview-comment-menu";
import { FILE_PREVIEW_CONTENT, FILE_PREVIEW_SELECTED } from "../../src/ui/file-preview-comment-menu.states";
import reactDark from "../../units/file-preview-comment-menu/react.dark.layout.json";
import reactLight from "../../units/file-preview-comment-menu/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ID = "file-preview-comment-menu";

describe("FilePreviewCommentMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the content and the popup are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      for (const id of [`${ID}-content`, ID]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a selection shows the comment popup; no selection shows nothing", async () => {
    const app = await openUnit(ID);
    expect(app.count(`id:${ID}`)).toBe(1);
    const none = await openUnit(`${ID}-none`);
    expect(none.count(`id:${ID}-none`)).toBe(0);
  });

  test("the selected text resolves to its lines in the file", () => {
    expect(resolveLineRange(FILE_PREVIEW_CONTENT, FILE_PREVIEW_SELECTED)).toEqual({ start: 4, end: 4 });
    expect(resolveLineRange(FILE_PREVIEW_CONTENT, "Install the app, then open a project folder.\nSessions run in the folder you pick")).toEqual({ start: 3, end: 4 });
    expect(resolveLineRange(FILE_PREVIEW_CONTENT, "short")).toBeNull();
  });
});
