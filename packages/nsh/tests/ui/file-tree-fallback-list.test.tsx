import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { fileTreeFallbackListStates } from "../../src/ui/file-tree-fallback-list.states";
import reactDark from "../../units/file-tree-fallback-list/react.dark.layout.json";
import reactLight from "../../units/file-tree-fallback-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...fileTreeFallbackListStates];
const list = (key: string) => `file-tree-fallback-list-${key}`;

describe("FileTreeFallbackList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("file-tree-fallback-list", { colorScheme: scheme });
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

  test("shows React's texts", async () => {
    const app = await openUnit("file-tree-fallback-list");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each state says what it is waiting for", async () => {
    const app = await openUnit("file-tree-fallback-list");
    expect(app.shows(`id:${list("loading")}-loading`)).toBe(true);
    expect(app.shows(`id:${list("tree")}-loading`)).toBe(false);
    expect(app.shows(`id:${list("searching")}-searching`)).toBe(true);
    expect(app.shows(`id:${list("empty")}-empty`)).toBe(true);
    expect(app.shows(`id:${list("content-searching")}-content-searching`)).toBe(true);
    expect(app.texts()).toContain("Couldn't list /home/dev/openchamber: permission denied.");
  });

  test("a result opens as a preview, and a second press pins it", async () => {
    const app = await openUnit("file-tree-fallback-list");
    expect(app.accessibility(`id:${list("results")}-result-1`)?.selected).toBe(true);
    await app.press(`id:${list("results")}-result-2`);
    expect(probeCount(app, `${list("results")}:open:README.md:preview`)).toBe(1);
    await app.press(`id:${list("results")}-result-2`);
    expect(probeCount(app, `${list("results")}:open:README.md:pin`)).toBe(1);
  });

  test("a failed listing offers Refresh, which reloads once", async () => {
    const app = await openUnit("file-tree-fallback-list");
    expect(app.accessibility(`id:${list("error")}-refresh`)).toMatchObject({ role: "button", name: "Refresh" });
    await app.press(`id:${list("error")}-refresh`);
    expect(probeCount(app, `${list("error")}:refresh`)).toBe(1);
  });
});
