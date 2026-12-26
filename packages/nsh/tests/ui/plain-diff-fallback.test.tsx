import { expect, test } from "nsh/test";

import { plainDiffFallbackStates } from "../../src/ui/plain-diff-fallback.states";
import reactDark from "../../units/plain-diff-fallback/react.dark.layout.json";
import reactLight from "../../units/plain-diff-fallback/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

/** A browser draws no line for the newline a text ends with. */
const drawn = (diff: string) => diff.replace(/\n$/, "");

test("replaces a mounted patch and exposes exactly the retained text through the cap", async () => {
  const app = await openUnit("plain-diff-fallback", {}, { case: "interactive" });
  const [short, , scrollable, capped] = plainDiffFallbackStates;
  expect(app.texts()).toContain(drawn(scrollable.diff));

  await app.press("id:show-capped-patch");
  const retained = capped.diff.split("\n").slice(0, 2_000).join("\n");
  expect(app.texts()).toContain(`${retained}\n…`);
  expect(app.texts()).not.toContain(drawn(scrollable.diff));

  await app.press("id:show-short-patch");
  expect(app.texts()).toContain(drawn(short.diff));
  expect(app.texts()).not.toContain(`${retained}\n…`);
  expect(app.layout("id:editable-patch")?.height).toBe(124);
});

test("moves the patch inside its viewport and reports the scroll in both directions", async () => {
  const app = await openUnit("plain-diff-fallback", {}, { case: "interactive" });
  const scroller = "id:editable-patch-scroller";
  const patch = "id:editable-patch";
  const position = app.layout(patch);
  if (!position) throw new Error("Missing mounted patch");
  const frame = app.layout(scroller);

  await app.scroll(scroller, 128);
  expect(app.layout(patch)?.y).toBe(position.y - 128);
  expect(app.layout(scroller)).toEqual(frame);
  expect(probeCount(app, "patch-scroll:128")).toBeGreaterThan(0);

  const returns = probeCount(app, "patch-scroll:0");
  await app.scroll(scroller, -128);
  expect(app.layout(patch)?.y).toBe(position.y);
  expect(probeCount(app, "patch-scroll:0")).toBeGreaterThan(returns);
});

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`matches the frozen preview fills and code typography in ${scheme}`, async () => {
    const app = await openUnit("plain-diff-fallback", { colorScheme: scheme });
    const texts = app.texts();
    for (const node of reference.nodes) {
      const selector = `id:${node.testID}`;
      if (node.textBounds) {
        if (node.text == null) throw new Error(`Missing reference text for ${selector}`);
        const line = node.text.replace(/\n$/, "");
        const preview = node.testID.replace(/-line-\d+$/, "");
        expect({ line, inPreview: texts.some((text) => text.split("\n").includes(line)) }).toEqual({ line, inPreview: true });
        const pattern = line.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
        expect(app.spanStyle(`id:${preview} >> text:/${pattern}/`)).toMatchObject({
          color: node.color,
          fontSize: node.font.size,
          fontWeight: node.font.weight,
          lineHeight: node.font.lineHeight,
        });
      } else {
        expectReactBox({ id: selector, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: selector, fill: node.background });
      }
    }
    expect(texts).not.toContain("+item-1998");
  });
}
