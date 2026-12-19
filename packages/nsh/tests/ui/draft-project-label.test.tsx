import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { draftProjectLabelStates } from "../../src/ui/draft-project-label.states";
import reactDark from "../../units/draft-project-label/react.dark.layout.json";
import reactLight from "../../units/draft-project-label/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("Draft project label", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-project-label", { colorScheme: scheme });
      await app.waitFor("id:draft-project-label-rtl");
      for (const { id } of draftProjectLabelStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React state ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("draft-project-label");
    await app.waitFor("id:draft-project-label-rtl");
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text && node.testID !== "draft-project-label-folded") expect(texts).toContain(node.text);
    }
  });

  test("trims a supplied name and uses the directory name or root when no name is supplied", async () => {
    const app = await openUnit("draft-project-label");
    expect(app.texts()).toContain("Orchard");
    expect(app.texts()).toContain("field-notes");
    expect(app.texts()).toContain("/");
  });

  test("leaves decorative project icons out of the accessibility tree", async () => {
    const app = await openUnit("draft-project-label");
    for (const { id, part } of draftProjectLabelStates) {
      if (part === "icon") expect(app.accessibility(`id:${id}`)).toBeNull();
    }
  });

  test("keeps the folded project name available to assistive technology", async () => {
    const app = await openUnit("draft-project-label");
    expect(app.texts()).not.toContain("Orchard tools");
    expect(app.accessibility("id:draft-project-label-folded")?.name).toBe("Orchard tools");
  });
});
