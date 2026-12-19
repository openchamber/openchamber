import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { inlineDiffViewerStates } from "../../src/ui/inline-diff-viewer.states";
import reactDark from "../../units/inline-diff-viewer/react.dark.layout.json";
import reactLight from "../../units/inline-diff-viewer/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...inlineDiffViewerStates];
const viewer = (key: string) => `inline-diff-viewer-${key}`;

describe("InlineDiffViewer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("inline-diff-viewer", { colorScheme: scheme });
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
    const app = await openUnit("inline-diff-viewer");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a binary file says its content cannot be viewed", async () => {
    const app = await openUnit("inline-diff-viewer");
    expect(app.texts()).toContain("Content of this file cannot be viewed.");
  });

  test("an image diff shows original and modified, a new image only as new", async () => {
    const app = await openUnit("inline-diff-viewer");
    expect(app.shows(`id:${viewer("image-side")}-original`)).toBe(true);
    expect(app.shows(`id:${viewer("image-side")}-modified`)).toBe(true);
    expect(app.shows(`id:${viewer("image-new")}-original`)).toBe(false);
    expect(app.texts()).toContain("New");
    const original = app.layout(`id:${viewer("image-side")}-original`);
    const modified = app.layout(`id:${viewer("image-side")}-modified`);
    expect(original?.y).toBe(modified?.y);
    const stackedOriginal = app.layout(`id:${viewer("image-stacked")}-original`);
    const stackedModified = app.layout(`id:${viewer("image-stacked")}-modified`);
    expect((stackedModified?.y ?? 0) > (stackedOriginal?.y ?? 0)).toBe(true);
  });
});
