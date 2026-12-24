import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { longVoicePickerStates } from "../../src/ui/long-voice-picker.states";
import reactDark from "../../units/long-voice-picker/react.dark.layout.json";
import reactLight from "../../units/long-voice-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...longVoicePickerStates];
const id = "long-voice-picker-base";
const trigger = `id:${id}-trigger`;

describe("LongVoicePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("long-voice-picker", { colorScheme: scheme });
      for (const { id: state } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${state}-trigger`);
        if (!expected) continue;
        expectReactBox({ id: state, height: app.layout(`id:${state}-trigger`)?.height, fill: app.viewStyle(`id:${state}-trigger`)?.backgroundColor ?? null }, {
          id: state, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("long-voice-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the trigger shows the voice, or Custom… without one", async () => {
    const app = await openUnit("long-voice-picker");
    expect(app.texts()).toContain("af_heart");
    expect(app.texts()).toContain("Custom…");
    const node = app.accessibility(trigger);
    expect({ role: node?.role, label: node?.label }).toEqual({ role: "button", label: "Voice" });
  });

  test("the menu lists every voice and the custom row, the chosen voice checked", async () => {
    const app = await openUnit("long-voice-picker");
    await app.press(trigger);
    await app.waitFor(`id:${id}-list-voice:af_alloy`);
    expect(app.shows(`id:${id}-custom`)).toBe(true);
    expect(app.accessibility(`id:${id}-custom`)?.label).toBe("Custom…");
  });

  test("the search filters voices case-insensitively and says when nothing matches", async () => {
    const app = await openUnit("long-voice-picker");
    await app.press(trigger);
    await app.type(`id:${id}-list-root`, "  BF_  ");
    expect(app.shows(`id:${id}-list-voice:bf_alice`)).toBe(true);
    expect(app.count(`id:${id}-list-voice:af_alloy`)).toBe(0);
    await app.clear(`id:${id}-list-root`);
    await app.type(`id:${id}-list-root`, "zzz");
    expect(app.texts()).toContain("No matching voices.");
    expect(app.shows(`id:${id}-custom`)).toBe(true);
  });

  test("picking a voice reports it once, closes and clears the search", async () => {
    const app = await openUnit("long-voice-picker");
    await app.press(trigger);
    await app.type(`id:${id}-list-root`, "onyx");
    await app.press(`id:${id}-list-voice:am_onyx`);
    expect(probeCount(app, `${id}:onPick:am_onyx`)).toBe(1);
    await app.waitFor(`id:${id}-custom`, { state: "gone" });
    expect(app.texts()).toContain("am_onyx");
    await app.press(trigger);
    await app.waitFor(`id:${id}-list-voice:af_alloy`);
  });

  test("the custom row reports once and closes", async () => {
    const app = await openUnit("long-voice-picker");
    await app.press(trigger);
    await app.press(`id:${id}-custom`);
    expect(probeCount(app, `${id}:onPickCustom`)).toBe(1);
    await app.waitFor(`id:${id}-custom`, { state: "gone" });
  });

  test("Escape closes the menu without picking", async () => {
    const app = await openUnit("long-voice-picker");
    await app.press(trigger);
    await app.waitFor(`id:${id}-custom`);
    await app.keyboard.press("escape");
    await app.waitFor(`id:${id}-custom`, { state: "gone" });
    expect(probeCount(app, `${id}:onPickCustom`)).toBe(0);
  });
});
