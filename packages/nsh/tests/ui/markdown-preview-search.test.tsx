import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { countPreviewMatches, markdownPreviewSearchStates } from "../../src/ui/markdown-preview-search.states";
import reactDark from "../../units/markdown-preview-search/react.dark.layout.json";
import reactLight from "../../units/markdown-preview-search/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...markdownPreviewSearchStates];
const id = "markdown-preview-search-open";
const input = `id:${id}-input`;
const match = (app: Awaited<ReturnType<typeof openUnit>>) => app.storage()[`${id}:match`];

describe("MarkdownPreviewSearch", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-preview-search", { colorScheme: scheme });
      for (const { id: state } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === state);
        if (!expected) {
          expect({ id: state, shown: app.count(`id:${state}`) }).toEqual({ id: state, shown: 0 });
          continue;
        }
        expectReactBox({ id: state, height: app.layout(`id:${state}`)?.height, fill: app.viewStyle(`id:${state}`)?.backgroundColor ?? null }, {
          id: state, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-preview-search");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("matching is trimmed, case-insensitive and non-overlapping", () => {
    expect(countPreviewMatches("hello world", "   ")).toBe(0);
    expect(countPreviewMatches("Hello HELLO hello", "hello")).toBe(3);
    expect(countPreviewMatches("aaaa", "aaa")).toBe(1);
    expect(countPreviewMatches("alpha beta", "  beta  ")).toBe(1);
  });

  test("a closed search draws nothing", async () => {
    const app = await openUnit("markdown-preview-search");
    expect(app.count("id:markdown-preview-search-closed")).toBe(0);
  });

  test("typing searches after the debounce and shows the position", async () => {
    const app = await openUnit("markdown-preview-search");
    await app.type(input, "alpha");
    await app.waitFor("text:1/2");
    expect(app.texts()).toContain("1/2");
    await app.waitUntil(() => match(app) === "1/2");
    expect(app.accessibility(`id:${id}-count`)?.label).toBe("1 of 2");
  });

  test("next and previous wrap around the matches", async () => {
    const app = await openUnit("markdown-preview-search");
    await app.type(input, "alpha");
    await app.waitFor("text:1/2");
    await app.press(`id:${id}-next`);
    expect(app.texts()).toContain("2/2");
    await app.press(`id:${id}-previous`);
    expect(app.texts()).toContain("1/2");
    await app.press(`id:${id}-previous`);
    expect(app.texts()).toContain("2/2");
  });

  test("Return moves to the next match", async () => {
    const app = await openUnit("markdown-preview-search");
    await app.type(input, "alpha");
    await app.waitFor("text:1/2");
    await app.submit(input);
    expect(app.texts()).toContain("2/2");
  });

  test("a query without matches says so and disables the arrows", async () => {
    const app = await openUnit("markdown-preview-search");
    expect(app.enabled(`id:${id}-next`)).toBe(false);
    expect(app.enabled(`id:${id}-previous`)).toBe(false);
    await app.type(input, "zeta");
    await app.wait(120);
    expect(app.texts()).toContain("No matches");
    expect(app.enabled(`id:${id}-next`)).toBe(false);
  });

  test("the close button and Escape close the search once", async () => {
    const app = await openUnit("markdown-preview-search");
    await app.press(`id:${id}-close`);
    expect(probeCount(app, `${id}:onOpenChange:false`)).toBe(1);
    expect(app.count(`id:${id}`)).toBe(0);
    expect(match(app)).toBe("none");
    await app.type("id:markdown-preview-search-narrow-input", "alpha");
    await app.keyboard.press("escape");
    expect(probeCount(app, "markdown-preview-search-narrow:onOpenChange:false")).toBe(1);
  });

  test("every control is named", async () => {
    const app = await openUnit("markdown-preview-search");
    expect(app.count(`${input} >> label:Find in preview`)).toBe(1);
    for (const [part, label] of [["previous", "Previous match"], ["next", "Next match"], ["close", "Close search"]] as const) {
      const node = app.accessibility(`id:${id}-${part}`);
      expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label });
    }
  });
});
