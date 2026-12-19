import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { releaseNotesBodyStates } from "../../src/ui/release-notes-body.states";
import reactDark from "../../units/release-notes-body/react.dark.layout.json";
import reactLight from "../../units/release-notes-body/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ReleaseNotesBody", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height, ${scheme}`, async () => {
      const app = await openUnit("release-notes-body", { colorScheme: scheme });
      for (const { id } of releaseNotesBodyStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected.bounds.height });
      }
    });
  }

  test("a group shows three bullets, then shows more and less", async () => {
    const app = await openUnit("release-notes-body");
    const toggle = "id:release-notes-body-full-group-new-toggle";
    expect(app.accessibility(toggle)?.label).toBe("Show 1 more");
    await app.press(toggle);
    expect(app.accessibility(toggle)?.label).toBe("Show less");
  });

  test("folded notes show the first group and count the rest until Show all", async () => {
    const app = await openUnit("release-notes-body");
    const id = "release-notes-body-folded";
    expect(app.count(`id:${id}-group-improvements`)).toBe(0);
    expect(app.shows(`id:${id}-folded`)).toBe(true);
    await app.press(`id:${id}-show-all`);
    expect(app.count(`id:${id}-group-improvements`)).toBe(1);
    expect(app.count(`id:${id}-folded`)).toBe(0);
  });

  test("a single group never folds", async () => {
    const app = await openUnit("release-notes-body");
    expect(app.count("id:release-notes-body-plain-folded")).toBe(0);
  });
});
