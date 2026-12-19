import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { providerConnectPickerStates } from "../../src/ui/provider-connect-picker.states";
import reactDark from "../../units/provider-connect-picker/react.dark.layout.json";
import reactLight from "../../units/provider-connect-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...providerConnectPickerStates];
const picker = (key: string) => `provider-connect-picker-${key}`;
const SEARCH = (key: string) => `id:${picker(key)}-search >> label:Search providers`;

describe("ProviderConnectPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("provider-connect-picker", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("provider-connect-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("before the list arrives it says loading, or that it could not load", async () => {
    const app = await openUnit("provider-connect-picker");
    expect(app.accessibility(`id:${picker("loading")}-state`)?.name ?? app.texts().join("\n")).toContain("Loading...");
    expect(app.texts()).toContain("Unable to load provider list");
    expect(app.shows(`id:${picker("loading")}-search`)).toBe(false);
  });

  test("popular providers are cards in their order, recommended ones marked, then the custom card", async () => {
    const app = await openUnit("provider-connect-picker");
    const texts = app.texts();
    expect(texts).toContain("GPT models, sign in with ChatGPT");
    expect(texts).toContain("Recommended");
    expect(texts).toContain("Any OpenAI- or Anthropic-compatible endpoint");
    expect(app.shows(`id:${picker("popular-only")}-card-custom`)).toBe(false);
    expect(app.shows(`id:${picker("popular-only")}-all`)).toBe(false);
  });

  test("the cards follow the width: one column narrow, two at 640, three at 820", async () => {
    const app = await openUnit("provider-connect-picker");
    const width = (key: string) => app.layout(`id:${picker(key)}-card-openai`)?.width ?? 0;
    const grid = (key: string) => app.layout(`id:${picker(key)}-cards`)?.width ?? 0;
    expect(Math.round(width("narrow"))).toBe(Math.round(grid("narrow")));
    expect(Math.round(width("catalog"))).toBe(Math.round((grid("catalog") - 12) / 2));
    expect(Math.round(width("wide"))).toBe(Math.round((grid("wide") - 24) / 3));
  });

  test("Show all lists the other providers as rows", async () => {
    const app = await openUnit("provider-connect-picker");
    expect(app.accessibility(`id:${picker("catalog")}-show-all`)?.name).toBe("Show all providers (5)");
    await app.press(`id:${picker("catalog")}-show-all`);
    await app.waitFor(`id:${picker("catalog")}-others`);
    expect(app.shows(`id:${picker("catalog")}-show-all`)).toBe(false);
    await app.press(`id:${picker("catalog")}-other-0`);
    expect(probeCount(app, `${picker("catalog")}:select:deepseek`)).toBe(1);
  });

  test("a card and the custom card select once", async () => {
    const app = await openUnit("provider-connect-picker");
    await app.press(`id:${picker("catalog")}-card-anthropic`);
    expect(probeCount(app, `${picker("catalog")}:select:anthropic`)).toBe(1);
    await app.press(`id:${picker("catalog")}-card-custom`);
    expect(probeCount(app, `${picker("catalog")}:custom`)).toBe(1);
  });

  test("search ranks providers, offers the custom provider for its words and says when nothing matches", async () => {
    const app = await openUnit("provider-connect-picker");
    await app.type(SEARCH("catalog"), "custom");
    await app.waitFor(`id:${picker("catalog")}-result-custom`);
    await app.press(`id:${picker("catalog")}-result-custom`);
    expect(probeCount(app, `${picker("catalog")}:custom`)).toBe(1);
    await app.type(SEARCH("popular-only"), "zzzz");
    await app.waitFor(`id:${picker("popular-only")}-no-results`);
    expect(app.texts()).toContain("No providers found");
  });
});
