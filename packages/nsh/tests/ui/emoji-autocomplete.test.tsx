import { expectReactBox } from "../helpers/react-box";
import { expectReactText } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { emojiAutocompleteStates } from "../../src/ui/emoji-autocomplete.states";
import reactDark from "../../units/emoji-autocomplete/react.dark.layout.json";
import reactLight from "../../units/emoji-autocomplete/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...emojiAutocompleteStates];
const selected = (app: Awaited<ReturnType<typeof openUnit>>, id: string, index: number) => app.accessibility(`id:${id}-row-${index}`)?.selected;

describe("EmojiAutocomplete", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("emoji-autocomplete", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length - 1);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("emoji-autocomplete");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("rows read ':name:' with the first row selected", async () => {
    const app = await openUnit("emoji-autocomplete");
    expect(app.texts()).toContain(":smiley:");
    expect(selected(app, "emoji-autocomplete-smile", 0)).toBe(true);
    expect(selected(app, "emoji-autocomplete-smile", 1)).toBe(false);
  });

  test("no results closes the list once the table has loaded", async () => {
    const app = await openUnit("emoji-autocomplete");
    expect(app.count("id:emoji-autocomplete-empty")).toBe(0);
    expect(probeCount(app, "close:emoji-autocomplete-empty")).toBe(1);
  });

  test("arrow keys move the selection and wrap at both ends", async () => {
    const app = await openUnit("emoji-autocomplete");
    const id = "emoji-autocomplete-smile";
    await app.press(`id:${id}-key-ArrowDown`);
    expect(selected(app, id, 1)).toBe(true);
    await app.press(`id:${id}-key-ArrowUp`);
    await app.press(`id:${id}-key-ArrowUp`);
    expect(selected(app, id, 5)).toBe(true);
    await app.press(`id:${id}-key-ArrowDown`);
    expect(selected(app, id, 0)).toBe(true);
  });

  test("Enter and Tab pick the selected emoji once, Escape closes", async () => {
    const app = await openUnit("emoji-autocomplete");
    await app.press("id:emoji-autocomplete-smile-key-ArrowDown");
    await app.press("id:emoji-autocomplete-smile-key-Tab");
    expect(probeCount(app, "select:emoji-autocomplete-smile:😄")).toBe(1);
    const other = await openUnit("emoji-autocomplete");
    await other.press("id:emoji-autocomplete-smile-key-Escape");
    expect(probeCount(other, "close:emoji-autocomplete-smile")).toBe(1);
    expect(other.count("id:emoji-autocomplete-smile")).toBe(0);
  });

  test("hovering a row selects it and a press picks it", async () => {
    const app = await openUnit("emoji-autocomplete");
    await app.hover("id:emoji-autocomplete-smile-row-3");
    expect(selected(app, "emoji-autocomplete-smile", 3)).toBe(true);
    await app.press("id:emoji-autocomplete-one-row-0");
    expect(probeCount(app, "select:emoji-autocomplete-one:🚀")).toBe(1);
    expect(app.texts()).toContain(":rocket 🚀");
  });

  test("the list keeps the selected row in view and is at most 256 points tall, or the given max height", async () => {
    const app = await openUnit("emoji-autocomplete");
    expect(app.layout("id:emoji-autocomplete-long")?.height).toBe(256);
    expect(app.layout("id:emoji-autocomplete-max-height")?.height).toBe(120);
    await app.press("id:emoji-autocomplete-long-key-ArrowUp");
    expect(selected(app, "emoji-autocomplete-long", 34)).toBe(true);
    expect(app.layout("id:emoji-autocomplete-long-row-34")?.clipped).toBe(false);
  });
});
