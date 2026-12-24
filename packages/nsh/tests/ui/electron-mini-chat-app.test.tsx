import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { miniId } from "../../src/ui/electron-mini-chat-app.states";
import reactDark from "../../units/electron-mini-chat-app/react.dark.layout.json";
import reactLight from "../../units/electron-mini-chat-app/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("electron-mini-chat-app");
const composer = "id:mini-composer";
const editor = "id:composer-input";
const interrupt = `interrupt:${miniId}:{"resume":true}`;

describe("ElectronMiniChatApp", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`renders the session window under the sync provider in ${scheme}`, async () => {
      const app = await openUnit("electron-mini-chat-app", { colorScheme: scheme });
      const id = "electron-mini-chat-app";
      const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected) throw new Error(`Missing React Mini Chat fixture ${id}`);
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      expect(app.shows(composer)).toBe(true);
      expect(app.texts()).toContain("Mini Chat fixture");
    });
  }

  test("double Escape stops the current Mini Chat session and keeps the typed draft", async () => {
    const app = await open();
    const text = "a draft typed during the run";
    await app.type(editor, text);
    await app.keyboard.press("escape");
    expect(probeCount(app, interrupt)).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, interrupt)).toBe(1);
    expect(app.value(editor)).toBe(text);
    await app.keyboard.press("escape");
    expect(probeCount(app, interrupt)).toBe(1);
  });

  test("idle and outside-composer Escape are not an interrupt", async () => {
    const app = await open();
    await app.press("id:mini-busy");
    await app.keyboard.press("escape");
    await app.keyboard.press("escape");
    await app.type(editor, "a new draft");
    await app.keyboard.press("escape");
    await app.keyboard.press("escape");
    expect(probeCount(app, interrupt)).toBe(0);
    expect(app.value(editor)).toBe("a new draft");
  });

  test("an unavailable session replaces the composer; a draft shows it again", async () => {
    const app = await open();
    await app.press("id:mini-missing");
    await app.waitFor("id:mini-unavailable");
    expect(app.texts()).toContain("Session unavailable");
    expect(app.shows(composer)).toBe(false);
    await app.press("id:mini-draft");
    await app.waitFor(composer);
    expect(app.count("id:mini-unavailable")).toBe(0);
  });
});
