import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/code-selection-comment-menu/react.dark.layout.json";
import reactLight from "../../units/code-selection-comment-menu/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const open = (state: string) => openUnit("code-selection-comment-menu", {}, { state });

describe("CodeSelectionCommentMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the fixture is drawn with React's size, ${scheme}`, async () => {
      const app = await openUnit("code-selection-comment-menu", { colorScheme: scheme });
      expect(app.layout("id:fixture")?.height).toBe(react.root.height);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("code-selection-comment-menu");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the selection menu offers a comment", async () => {
    const app = await open("selection-menu");
    expect(app.texts()).toContain(t("chat.textSelection.actions.comment"));
    expect(app.count("id:selection-menu-highlight")).toBe(0);
  });

  test("comment mode marks the selected lines", async () => {
    const app = await open("selection-comment");
    expect(app.count("id:selection-comment-highlight")).toBe(1);
  });
});
