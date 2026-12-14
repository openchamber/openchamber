import { describe, expect, test } from "nsh/test";

import { markdownSvgStates } from "../../src/ui/markdown-svg.states";
import reactDark from "../../units/markdown-svg/react.dark.layout.json";
import reactLight from "../../units/markdown-svg/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const baseId = "markdown-svg-base";

function nativeImageKey(source: string) {
  const digest = crypto.createHash("sha256").update(source).digest("hex").slice(0, 32);
  return `data:image/svg+xml;nsh-key=${digest}`;
}

describe("MarkdownSvg", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const react: ReferenceDump = reference;
      const app = await openUnit("markdown-svg", { colorScheme: scheme });
      for (const { id, outcome, props } of markdownSvgStates) {
        expect(react.nodes.some((node) => node.testID === `${id}-frame`)).toBe(true);
        if (outcome === "failed") {
          expect(react.nodes.some((node) => node.testID === `${id}-failed`)).toBe(true);
          await app.failImages(nativeImageKey(props.code));
          expect(app.count(`id:${id}-img`)).toBe(0);
          expect(probeCount(app, id)).toBe(1);
        } else {
          expect(react.nodes.some((node) => node.testID === id)).toBe(true);
          expect(react.nodes.some((node) => node.testID === `${id}-img`)).toBe(true);
          expect(app.accessibility(`id:${id}-img`)).toMatchObject({ role: "image", name: "svg" });
        }
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("loads the exact authored bytes as a data image", async () => {
    const app = await openUnit("markdown-svg");
    const source = markdownSvgStates.find(({ id }) => id === baseId)!.props.code;
    const altText = `id:${baseId} >> text:svg`;
    expect(app.accessibility(`id:${baseId}-img`)).toMatchObject({ role: "image", name: "svg" });
    expect(app.count(altText)).toBe(0);
    await app.failImages(nativeImageKey(source));
    expect(app.count(`id:${baseId}-img`)).toBe(1);
    expect(app.accessibility(`id:${baseId}-img`)).toMatchObject({ role: "image", name: "svg" });
    expect(app.count(altText)).toBe(1);
    expect(app.texts()).not.toContain(source);
  });

  test("the block reference returns the original source for selection copy", async () => {
    const app = await openUnit("markdown-svg", {}, { observeSource: "true" });
    for (const { id, props } of markdownSvgStates) {
      expect(app.storage()[`${id}-source`]).toBe(props.code);
    }
  });

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-svg");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual([]);
  });
});
