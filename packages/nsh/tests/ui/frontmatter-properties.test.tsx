import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { frontmatterPropertiesStates } from "../../src/ui/frontmatter-properties.states";
import reactDark from "../../units/frontmatter-properties/react.dark.layout.json";
import reactLight from "../../units/frontmatter-properties/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("FrontmatterProperties", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("frontmatter-properties", { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id } of frontmatterPropertiesStates) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      for (const { testID, background } of nodes) {
        if (testID?.includes("-item-")) {
          expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            id: testID, fill: background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("frontmatter-properties");
    const nodes: ReferenceNode[] = reactLight.nodes;
    const texts = app.texts();
    for (const node of nodes) {
      if (node.text) expect(texts).toContain(node.text);
    }
  });

  test("renders the parsed properties in order, preserving each value and empty cell", async () => {
    const app = await openUnit("frontmatter-properties");
    const base = "frontmatter-properties-base";
    expect(app.accessibility(`id:${base}`)?.role).toBe("list");

    const visibleCells = [
      ["title", "Release plan"],
      ["draft", "true"],
      ["tags", "docs", "release"],
      ["owner", "name: Ana"],
      ["empty"],
    ].flat();
    expect(app.texts().slice(0, visibleCells.length)).toEqual(visibleCells);
    const row = (index: number, part: string) => app.layout(`id:${base}-property-${index}-${part}`);
    expect(matchesReactHeight(row(4, "value")?.height, 0)).toBe(true);
    expect(row(4, "key")?.height).toBe(row(0, "key")?.height);
    expect(row(4, "key")?.x).toBe(row(0, "key")?.x);
    expect(app.count("id:frontmatter-properties-empty-list-property-1-value-item-0")).toBe(0);
    expect(app.count("id:frontmatter-properties-empty-property-0-key")).toBe(0);
    expect(app.texts()).toContain("x");
  });

  test("keeps raw TOML, invalid YAML and sequence YAML as written", async () => {
    const app = await openUnit("frontmatter-properties");
    const texts = app.texts();
    expect(texts).toContain('title = "x"');
    expect(texts).toContain("key: [unclosed");
    expect(texts).toContain("- a\n- b");
    expect(app.count("id:frontmatter-properties-raw-sequence-property-0-key")).toBe(0);
  });

  test("preserves line breaks, wraps chips, and mirrors the columns in RTL", async () => {
    const app = await openUnit("frontmatter-properties");
    expect(app.texts()).toContain("Planning\n  Draft note\n  Final note");
    expect(app.texts()).toContain("name: Ana\nteam: Docs");
    expect(app.texts()).toContain("خطة لإصدار الوثائق المترجمة");
    const firstItem = app.layout("id:frontmatter-properties-narrow-property-1-value-item-0");
    const secondItem = app.layout("id:frontmatter-properties-narrow-property-1-value-item-1");
    if (!firstItem || !secondItem) throw new Error("Missing narrow list items");
    expect(secondItem.y).toBeGreaterThan(firstItem.y);

    const term = app.layout("id:frontmatter-properties-rtl-property-0-key");
    const value = app.layout("id:frontmatter-properties-rtl-property-0-value");
    if (!term || !value) throw new Error("Missing RTL property");
    expect(term.x).toBeGreaterThan(value.x);
  });
});
