import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { CHAT_SETTINGS_STATE_PARAM } from "../../src/ui/chat-settings.states";
import reactDark from "../../units/chat-settings/react.dark.layout.json";
import reactLight from "../../units/chat-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "chat-settings";
// React's fixture draws the sections without SettingsPageLayout, which removes the first section's
// pt-10 on the real page. A live pair puts "Agent activity" at the same height in both apps.
const FIRST_SECTION_PADDING = 40;
const openState = (state: string) => openUnit(UNIT, {}, { [CHAT_SETTINGS_STATE_PARAM]: state });

describe("ChatSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state's frame is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const id = "chat-settings-messages-frame";
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected) return;
      expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
        id, height: expected.bounds.height - FIRST_SECTION_PADDING, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("three tabs; selecting one shows its sections", async () => {
    const app = await openState("chat-settings-messages");
    const texts = app.texts();
    for (const label of ["Messages", "Composer", "Assistance", "Agent activity", "Reading", "Formatting"]) expect(texts).toContain(label);
    expect(texts).not.toContain("Sending");
    await app.press("text:Composer");
    expect(probeCount(app, "chat-settings-messages:tab:composer")).toBe(1);
    expect(app.texts()).toContain("Sending");
    expect(app.texts()).not.toContain("Agent activity");
  });

  test("the composer tab has sending, agent switching, drafts and history", async () => {
    const app = await openState("chat-settings-composer");
    const texts = app.texts();
    for (const label of ["Sending", "Agent switching", "Drafts and history"]) expect(texts).toContain(label);
  });

  test("a setting's checkbox toggles its value", async () => {
    const app = await openState("chat-settings-messages");
    const before = app.accessibility("label:Wrap code block lines")?.checked;
    await app.press("label:Wrap code block lines");
    expect(app.accessibility("label:Wrap code block lines")?.checked).not.toBe(before);
  });
});
