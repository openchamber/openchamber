import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fileTreeDropIndicatorStates } from "../../src/ui/file-tree-drop-indicator.states";
import reactDark from "../../units/file-tree-drop-indicator/react.dark.layout.json";
import reactLight from "../../units/file-tree-drop-indicator/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "file-tree-drop-indicator";

function premultipliedFill(color: string | null) {
  if (!color) return null;
  const alpha = Number.parseInt(color.slice(7, 9), 16);
  const channels = [1, 3, 5].map((start) => Math.round(Number.parseInt(color.slice(start, start + 2), 16) * alpha / 255));
  return [...channels, alpha];
}

describe("FileTreeDropIndicator", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      for (const { id } of fileTreeDropIndicatorStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: premultipliedFill(app.viewStyle(`id:${id}`)?.backgroundColor ?? null),
        }, {
          id, height: expected.bounds.height, fill: premultipliedFill(expected.background),
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    const texts = app.texts();
    expect(texts).toEqual(reactLight.nodes.flatMap((node: { text: string | null }) => node.text ? [node.text] : []));
  });

  test("shows no indicator without a target and gives upload priority over move", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    expect(app.count(`id:${unit}-empty`)).toBe(0);
    expect(app.shows(`id:${unit}-both-folder-received`)).toBe(true);
    expect(app.texts()).toContain("Завантажити в inbox");
    expect(app.shows(`id:${unit}-uploading-loader-4`)).toBe(true);
    expect(app.shows(`id:${unit}-move-folder-received`)).toBe(true);
    expect(app.count(`id:${unit}-move-loader-4`)).toBe(0);
    expect(app.accessibility("role:button")).toBeNull();
  });

  test("keeps the icon at the start and the narrow label on one line", async () => {
    const app = await openUnit(unit);
    await app.waitFor("id:fixture");
    for (const [name, direction] of [["narrow", "ltr"], ["rtl", "rtl"]] as const) {
      const indicator = app.layout(`id:${unit}-${name}`);
      const icon = app.layout(`id:${unit}-${name}-folder-received`);
      expect(indicator?.height).toBe(32);
      expect(icon?.width).toBe(16);
      const start = indicator && icon && (direction === "rtl"
        ? indicator.x + indicator.width - icon.x - icon.width
        : icon.x - indicator.x);
      expect(start).toBe(9);
    }
  });
});
