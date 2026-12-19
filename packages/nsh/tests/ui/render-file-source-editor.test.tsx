import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { renderFileSourceEditorStates } from "../../src/ui/render-file-source-editor.states";
import reactDark from "../../units/render-file-source-editor/react.dark.layout.json";
import reactLight from "../../units/render-file-source-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "render-file-source-editor";

describe("renderFileSourceEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every editor and mask is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const id of renderFileSourceEditorStates.flatMap((state) => [state.id, `${state.id}-mask`])) {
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
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a pending navigation masks the editor with its message", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:render-file-source-editor-masked-mask")).toBe(1);
    expect(app.count("id:render-file-source-editor-mask")).toBe(0);
    expect(app.texts()).toContain("Opening file at change...");
  });

  test("every editor marks itself as detachable once", async () => {
    const app = await openUnit(UNIT);
    expect(probeCount(app, "render-file-source-editor:markDetachableEditor")).toBe(1);
  });
});
