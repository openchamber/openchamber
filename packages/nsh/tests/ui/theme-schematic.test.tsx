import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { resolveSchematicColors } from "../../src/ui/theme-schematic-art";
import { themeSchematicStates } from "../../src/ui/theme-schematic.states";
import reactDark from "../../units/theme-schematic/react.dark.layout.json";
import reactLight from "../../units/theme-schematic/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("ThemeSchematic", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("theme-schematic", { colorScheme: scheme });
      for (const { id } of themeSchematicStates) {
        const frame = `${id}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React frame: ${frame}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React preview: ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        const layout = app.layout(`id:${id}`);
        expectReactBox({ id, width: layout?.width, height: layout?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, width: expected.bounds.width, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("the decorative drawings have no text or focusable controls", async () => {
    const app = await openUnit("theme-schematic");
    expect(app.texts()).toEqual([]);
    expect(app.count("role:button")).toBe(0);
  });

  test("scales both drawings to their frames without exposing the illustration to accessibility", async () => {
    const app = await openUnit("theme-schematic");
    for (const { id, width, props } of themeSchematicStates) {
      const target = `id:${id}`;
      const height = props.layout === "phone" ? width * 180 / 100 : width * 150 / 240;
      expect(app.layout(target)).toMatchObject({ width, height });
      expect(app.accessibility(target)).toBeNull();
    }
  });

  test("a resting row title is halfway between the text and the muted text", () => {
    const split = themeSchematicStates.find(({ id }) => id === "theme-schematic-split");
    if (!split) throw new Error("Missing split preview themes");
    const { foreground, mutedForeground, titleRest: [color] } = resolveSchematicColors(split.props.theme);
    const red = (hex: string) => Number.parseInt(hex.slice(1, 3), 16);
    expect(Math.abs(red(color) - (red(foreground) + red(mutedForeground)) / 2)).toBeLessThan(2);
  });

  test("uses the supplied theme's drawing colors, including fallbacks for omitted tokens", () => {
    const split = themeSchematicStates.find(({ id }) => id === "theme-schematic-split");
    if (!split?.props.splitWith) throw new Error("Missing split preview themes");
    expect(resolveSchematicColors(split.props.theme)).toMatchObject({
      background: "#181724",
      userBubble: "#49354e",
      inlineCode: "#9be0d2",
      prMerged: "#b696ff",
    });
    expect(resolveSchematicColors(split.props.splitWith)).toMatchObject({
      background: "#fffaf1",
      userBubble: "#f4ebe2",
      inlineCode: "#356b45",
      prMerged: "#836186",
    });
  });
});
