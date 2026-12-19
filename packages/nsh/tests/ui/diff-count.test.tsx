import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import reactDark from "../../units/diff-count/react.dark.layout.json";
import reactLight from "../../units/diff-count/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const COLORS = {
  light: { success: "#517734ff", error: "#b7493fff" },
  dark: { success: "#76ad4fff", error: "#da5b4aff" },
};

describe("DiffCount", () => {
  test("shows both counts with a typographic minus, zeros included", async () => {
    const app = await openUnit("diff-count");
    expect(app.shows("text:+12 −3")).toBe(true);
    expect(app.shows("text:+0 −0")).toBe(true);
  });

  test("hideZero leaves out a zero side, and the whole count when both are zero", async () => {
    const app = await openUnit("diff-count");
    expect(app.shows("text:+42")).toBe(true);
    expect(app.shows("text:−9")).toBe(true);
    expect(app.layout("id:diff-hide-both")).toBe(null);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`added is the success color, removed the error color (${scheme})`, async () => {
      const app = await openUnit("diff-count", { colorScheme: scheme });
      expect(app.spanStyle("text:+12").color).toBe(COLORS[scheme].success);
      expect(app.spanStyle("text:−3").color).toBe(COLORS[scheme].error);
    });

    test(`every state has the React height and font (${scheme})`, async () => {
      const app = await openUnit("diff-count", { colorScheme: scheme });
      for (const node of reference[scheme].nodes.filter((entry) => entry.bounds.height > 0)) {
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height }, { id: node.testID, height: node.bounds.height });
      }
    });
  }
});
