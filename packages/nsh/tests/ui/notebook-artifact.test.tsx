import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { notebookArtifactStates } from "../../src/ui/notebook-artifact.states";
import reactDark from "../../units/notebook-artifact/react.dark.layout.json";
import reactLight from "../../units/notebook-artifact/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { reactTextPieces } from "../helpers/react-text";

const states = [...notebookArtifactStates];
const base = "notebook-artifact-base";

describe("NotebookArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("notebook-artifact", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("notebook-artifact");
    // React draws line numbers with CSS and each code line as its own element, so its text has neither numbers nor breaks.
    const runs = app.texts().flatMap((text) => text.split("\n")).filter((text) => !/^\d+$/.test(text) || text === "255");
    const nodes = reactLight.nodes.filter((node: { text: string | null }) => node.text?.trim());
    expect(nodes.length).toBeGreaterThan(0);
    for (const { testID, text } of nodes) {
      expect({ testID, text, found: reactTextPieces(runs, text, [], () => true) !== null }).toEqual({ testID, text, found: true });
    }
  });

  test("the meta bar counts the cells and gives the size", async () => {
    const app = await openUnit("notebook-artifact");
    const texts = app.texts();
    expect(texts.some((entry) => entry.includes("5 cells") && entry.includes("18"))).toBe(true);
    expect(texts.some((entry) => entry === "0 cells")).toBe(true);
  });

  test("a notebook that is not JSON says it cannot be read", async () => {
    const app = await openUnit("notebook-artifact");
    expect(app.texts()).toContain("This notebook can't be read. Switch to the source to see the file.");
    expect(app.count("id:notebook-artifact-unreadable-meta")).toBe(0);
  });

  test("outputs keep their text without terminal colors, and an error shows its traceback", async () => {
    const app = await openUnit("notebook-artifact");
    expect(app.texts()).toContain("255");
    expect(app.texts()).toContain("KeyError Traceback (most recent call last)\nKeyError: 'mar'");
    expect(app.texts()).toContain("{'jan': 120, 'feb': 135}");
    expect(app.shows(`id:${base}-cell-3-output-0`)).toBe(true);
    expect(app.count(`id:${base}-cell-4-output-0`)).toBe(0);
  });

  test("an error without a traceback names the exception, and every other output kind draws in its own block", async () => {
    const app = await openUnit("notebook-artifact");
    const id = "notebook-artifact-outputs";
    expect(app.texts()).toContain("ErrorException: boom");
    for (const cell of [0, 1, 2]) expect(app.count(`id:${id}-cell-${cell}-output-0`)).toBe(1);
    expect(app.shows(`id:${id}-cell-3-output-0`)).toBe(false);
    expect(app.texts().some((entry) => entry.includes("4 cells"))).toBe(true);
  });
});
