import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { createEmojiInlinePicker, emojiInlinePicker } from "../../src/ui/emoji-inline-picker";
import { emojiInlinePickerStates } from "../../src/ui/emoji-inline-picker.states";
import reactDark from "../../units/emoji-inline-picker/react.dark.layout.json";
import reactLight from "../../units/emoji-inline-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const states = [...emojiInlinePickerStates];

describe("emojiInlinePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state's frame is drawn as React draws it, ${scheme}`, async () => {
      const app = await openUnit("emoji-inline-picker", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}-frame`)?.height }, { id, height: expected.bounds.height });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("emoji-inline-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the picker is 'emoji', 280 points wide and opens on typing only", () => {
    expect(emojiInlinePicker.id).toBe("emoji");
    expect(emojiInlinePicker.width).toBe(280);
    expect(emojiInlinePicker.typedOnly).toBe(true);
  });

  test("a match starts at the colon before the query", () => {
    const picker = createEmojiInlinePicker({ matchEmojiTrigger: (value, caret) => (value.slice(0, caret).endsWith(":smile") ? "smile" : null) });
    expect(picker.match("Thanks :smile", 13)).toEqual({ from: 7, query: "smile" });
    expect(picker.match("Thanks", 6)).toBe(null);
  });

  test("without the shortcode table nothing matches, as when the trigger rule finds nothing", () => {
    for (const state of states) expect(createEmojiInlinePicker().match(state.value, state.caret)).toBe(null);
  });

  test("the comment fields' picker matches by React's trigger rule", () => {
    for (const state of states) expect(emojiInlinePicker.match(state.value, state.caret)).toEqual(state.match ?? null);
  });

  test("the fixture's matches are React's trigger rule: none for times, URLs and one letter", async () => {
    const app = await openUnit("emoji-inline-picker");
    for (const state of states) {
      const expected = state.match ? `${state.match.from}:${state.match.query}` : "none";
      expect(app.texts()).toContain(`${state.value} ${expected}`);
    }
  });

  test("choosing an emoji writes the emoji and a space, never the shortcode", async () => {
    const app = await openUnit("emoji-inline-picker");
    await app.press("text::smiley:");
    expect(probeCount(app, "write:emoji-inline-picker-smile:😃 ")).toBe(1);
    expect(app.texts().some((text) => text.includes('"😃 "'))).toBe(true);
  });
});
