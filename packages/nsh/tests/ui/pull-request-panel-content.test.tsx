import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { pullRequestPanelContentStates } from "../../src/ui/pull-request-panel-content.states";
import reactDark from "../../units/pull-request-panel-content/react.dark.layout.json";
import reactLight from "../../units/pull-request-panel-content/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceFrame = {
  testID: string | null;
  bounds: { width: number; height: number };
  background: string | null;
  text: string | null;
};

const pullRequestTitle = "طلب سحب";
const folderGoneTitle = "لم يعد مجلد هذه الجلسة موجودًا";

describe("PullRequestPanelContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pull-request-panel-content", { colorScheme: scheme });
      await app.waitFor("id:fixture");
      expectReactBox({ id: "fixture", fill: app.viewStyle("id:fixture")?.backgroundColor ?? null }, { id: "fixture", fill: react.root.background });
      for (const { id } of pullRequestPanelContentStates) {
        const expected = react.nodes.find((node: ReferenceFrame) => node.testID === id);
        if (!expected) throw new Error(`Missing reference frame: ${id}`);
        const selector = `id:${id}`;
        const layout = app.layout(selector);
        expectReactBox({
          id, count: app.count(selector), width: layout?.width, height: layout?.height,
          fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, {
          id, count: 1, width: expected.bounds.width, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows the same translated content as React in every frame", async () => {
    const app = await openUnit("pull-request-panel-content");
    await app.waitFor("id:fixture");
    const texts = app.texts().join("");
    for (const { id, folderName } of pullRequestPanelContentStates) {
      const reference = reactLight.nodes.find((node: ReferenceFrame) => node.testID === id)?.text;
      if (!reference) throw new Error(`Missing reference text: ${id}`);
      const title = folderName ? folderGoneTitle : pullRequestTitle;
      expect(reference).toContain(title);
      expect(texts).toContain(reference);
      expect(app.count(`id:${id} >> text:${title}`)).toBe(1);
      expect(app.count(`id:${id} >> text:${folderName ? pullRequestTitle : folderGoneTitle}`)).toBe(0);
      if (folderName) {
        expect(reference).toContain(folderName);
        expect(app.count(`id:${id} >> text:/${folderName}/`)).toBe(1);
      }
    }
    expect(app.count("role:button")).toBe(0);
  });
});
