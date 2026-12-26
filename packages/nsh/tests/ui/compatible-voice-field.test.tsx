import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { compatibleVoiceFieldStates, SAVED_VOICE, THOUSAND_VOICES } from "../../src/ui/compatible-voice-field.states";
import reactDark from "../../units/compatible-voice-field/react.dark.layout.json";
import reactLight from "../../units/compatible-voice-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "compatible-voice-field";
const openCase = (state: string) => openUnit(UNIT, {}, { state });
const id = (state: string, part?: string) => `${UNIT}-${state}${part ? `-${part}` : ""}`;
const byId = (state: string, part?: string) => `id:${id(state, part)}`;
const input = (state: string) => byId(state, "input");
const short = (state: string) => byId(state, "select");
const long = (state: string) => byId(state, "long-trigger");
const longSearch = (state: string) => byId(state, "long-list-root");
const action = (state: string) => byId(state, "action");
const option = (state: string, value: string) => byId(state, `select-item-${value}`);
const changed = (app: App, value: string) => probeCount(app, `${UNIT}:voice:${value}`);
const retried = (app: App, state: string) => probeCount(app, `${id(state)}:retry:[]`);

const failureLines = [
  ["rejected", "The server didn't accept the request. It may need an API key, or a different one.", "Retry"],
  ["withheld", "The server wants an API key. The saved key hasn't been sent to this server yet.", "Send saved key"],
  ["unreachable", "Couldn't reach the speech server.", "Retry"],
  ["failed", "Couldn't load the server's voices.", "Retry"],
  ["redirected", "The server redirected the request to another address. Check the server URL, or type the voice name.", null],
  ["oversized", "The server's voice list is larger than 1 MB, so it can't be shown. Type the voice name instead.", null],
  ["invalid", "Enter a full address such as http://localhost:8880/v1, without a user name or password.", null],
  ["remote-disabled", "This OpenChamber server only uses speech servers on its own machine. To allow other hosts, set OPENCHAMBER_ALLOW_REMOTE_OPENAI_COMPAT_URLS=true where it runs.", null],
] as const;

type ReferenceNode = { testID: string | null; bounds: { height: number }; background: string | null; text?: string | null };

describe("CompatibleVoiceField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`each fixture state has React's parts, heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id: stateID, parts } of compatibleVoiceFieldStates) {
        const required = [stateID, `${stateID}-frame`, ...parts.map((part) => `${stateID}-${part}`)];
        for (const testID of required) {
          const expected = nodes.find((node) => node.testID === testID);
          expect({ testID, present: expected !== undefined }).toEqual({ testID, present: true });
          // The long picker names its trigger, React the picker itself.
          const drawn = testID === `${stateID}-long` ? `id:${testID}-trigger` : `id:${testID}`;
          expect(app.count(drawn)).toBe(1);
          if (!expected) continue;
          expectReactBox({ id: testID, height: app.layout(drawn)?.height, fill: app.viewStyle(drawn)?.backgroundColor ?? null }, {
            id: testID, height: expected.bounds.height, fill: expected.background,
          });
        }
        for (const part of ["input", "select", "long", "action"]) {
          if (parts.includes(part)) continue;
          expect(nodes.some((node) => node.testID === `${stateID}-${part}`)).toBe(false);
          expect(app.count(`id:${stateID}-${part}`)).toBe(0);
        }
      }
      const texts = app.texts();
      expect(texts).toContain("Voice");
      for (const { text } of nodes) if (text) expect(texts).toContain(text);
    });
  }

  test("uncommitted, loading and empty lists keep the saved voice in an enabled textbox", async () => {
    const app = await openUnit(UNIT);
    for (const state of ["base", "loading", "empty", "enterprise"]) {
      expect(app.accessibility(input(state))).toMatchObject({ role: "textbox", name: "Voice", disabled: false });
      expect(app.value(input(state))).toBe(SAVED_VOICE);
      expect(app.count(short(state))).toBe(0);
      expect(app.count(action(state))).toBe(0);
    }
    await app.clear(input("base"));
    expect(app.value(input("base"))).toBe("");
    expect(changed(app, "")).toBe(1);
    await app.type(input("base"), "af_bella+af_sky");
    expect(app.value(input("base"))).toBe("af_bella+af_sky");
    expect(app.value(input("short"))).toBe("af_bella+af_sky");
    expect(changed(app, "af_bella+af_sky")).toBe(1);
  });

  test("the selected server voice disappears while editing the address and returns when the current result arrives", async () => {
    const app = await openCase("short");
    expect(app.accessibility(short("short"))).toMatchObject({ role: "combobox", name: "Voice", disabled: false, expanded: false });
    expect(app.texts()).toContain(SAVED_VOICE);
    expect(app.count(input("short"))).toBe(0);
    await app.host.send("voice-field:edit-address");
    await app.host.send("voice-field:read-started");
    expect(app.count(short("short"))).toBe(0);
    expect(app.value(input("short"))).toBe(SAVED_VOICE);
    await app.host.send("voice-field:commit-address");
    expect(app.count(short("short"))).toBe(0);
    await app.host.send("voice-field:read-listed");
    expect(app.texts()).toContain(SAVED_VOICE);
    expect(app.count(short("short"))).toBe(1);
    expect(app.count(input("short"))).toBe(0);
  });

  test("an unlisted saved voice is preserved and shown in a Custom voice ID textbox", async () => {
    const app = await openCase("short-missing");
    expect(app.accessibility(input("short-missing"))).toMatchObject({ role: "textbox", name: "Custom voice ID", disabled: false });
    expect(app.texts()).toContain("Custom…");
    expect(app.value(input("short-missing"))).toBe(SAVED_VOICE);
    expect(changed(app, SAVED_VOICE)).toBe(0);
  });

  test("a new list keeps an input that has focus; passing through the input before the answer does not choose Custom", async () => {
    const active = await openCase("loading");
    await active.keyboard.press("tab");
    await active.keyboard.press("tab");
    await active.host.send("voice-field:read-listed");
    expect(active.texts()).toContain("Custom…");
    expect(active.value(input("loading"))).toBe(SAVED_VOICE);
    await active.keyboard.press("end");
    await active.keyboard.press("backspace");
    expect(active.value(input("loading"))).toBe("af_sk");
    expect(changed(active, "af_sk")).toBe(1);

    const passedThrough = await openCase("loading");
    await passedThrough.keyboard.press("tab");
    await passedThrough.keyboard.press("tab");
    await passedThrough.keyboard.press("shift+tab");
    await passedThrough.host.send("voice-field:read-listed");
    expect(passedThrough.texts()).toContain(SAVED_VOICE);
    expect(passedThrough.count(input("loading"))).toBe(0);
  });

  test("each failure has React's line and the correct enabled action, if any", async () => {
    const app = await openUnit(UNIT);
    for (const [state, line, label] of failureLines) {
      expect(app.texts()).toContain(line);
      expect(app.value(input(state))).toBe(SAVED_VOICE);
      if (label) expect(app.accessibility(action(state))).toMatchObject({ role: "button", name: label, disabled: false });
      else expect(app.count(action(state))).toBe(0);
    }
  });

  test("reloading for a changed key keeps the last result until the current list is supplied", async () => {
    const app = await openCase("rejected");
    await app.host.send("voice-field:read-started");
    expect(app.accessibility(action("rejected"))?.name).toBe("Retry");
    expect(app.value(input("rejected"))).toBe(SAVED_VOICE);
    await app.host.send("voice-field:read-listed");
    expect(app.texts()).toContain(SAVED_VOICE);
    expect(app.count(short("rejected"))).toBe(1);
    expect(app.count(action("rejected"))).toBe(0);
    expect(retried(app, "rejected")).toBe(0);
  });

  for (const state of ["rejected", "withheld", "unreachable", "failed"]) {
    test(`${state} activates the supplied retry once and renders the new result`, async () => {
      const app = await openCase(state);
      if (state === "withheld") {
        await app.press(action(state));
      } else {
        await app.keyboard.press("tab");
        await app.keyboard.press("tab");
        await app.keyboard.press("tab");
        await app.keyboard.press(state === "rejected" ? "space" : "enter");
      }
      expect(retried(app, state)).toBe(1);
      expect(app.count(action(state))).toBe(0);
      if (state === "unreachable") {
        expect(app.value(input(state))).toBe(SAVED_VOICE);
        await app.keyboard.press("end");
        await app.keyboard.press("backspace");
        expect(app.value(input(state))).toBe("af_sk");
      } else if (state === "failed") {
        expect(app.accessibility(long(state))).toMatchObject({ role: "button", name: "Voice", disabled: false });
        await app.keyboard.press("enter");
        await app.waitFor(longSearch(state));
      } else {
        expect(app.count(short(state))).toBe(1);
        expect(app.texts()).toContain(SAVED_VOICE);
      }
    });
  }

  test("the short list distinguishes server IDs from the Custom action without rewriting the saved voice", async () => {
    const app = await openCase("short");
    await app.press(short("short"));
    await app.press(option("short", "custom"));
    expect(app.value(input("short"))).toBe(SAVED_VOICE);
    expect(changed(app, SAVED_VOICE)).toBe(0);
    for (const voice of ["custom", "$custom"]) {
      await app.press(short("short"));
      const row = option("short", `voice:${voice}`);
      expect(app.accessibility(`role:option[${voice}]`)).toMatchObject({ role: "option", name: voice, disabled: false });
      await app.press(row);
      expect(changed(app, voice)).toBe(1);
      expect(app.count(input("short"))).toBe(0);
      expect(app.accessibility(short("short"))?.expanded).toBe(false);
    }
    await app.press(short("short"));
    await app.press(option("short", "custom"));
    expect(app.value(input("short"))).toBe("$custom");
    expect(app.texts()).toContain("Custom…");
    expect(changed(app, "$custom")).toBe(1);
    expect(changed(app, "custom")).toBe(1);

    await app.press(short("short"));
    await app.press(option("short", "voice:af_bella"));
    expect(changed(app, "af_bella")).toBe(1);
    expect(app.count(input("short"))).toBe(0);
  });

  test("a narrow trigger keeps the full saved ID and the RTL trigger opens the same choices", async () => {
    const narrow = await openCase("narrow");
    const voice = "voice_with_a_long_server_generated_identifier";
    await narrow.press(short("narrow"));
    await narrow.press(option("narrow", `voice:${voice}`));
    expect(changed(narrow, voice)).toBe(1);
    expect(narrow.count(input("narrow"))).toBe(0);

    const rtl = await openCase("rtl");
    await rtl.press(short("rtl"));
    expect(rtl.accessibility("role:option[Custom…]")).toMatchObject({ name: "Custom…", disabled: false });
    expect(rtl.count(option("rtl", `voice:${SAVED_VOICE}`))).toBe(1);
  });

  test("the select opens from the keyboard, Escape preserves the value and arrow keys choose a voice", async () => {
    const app = await openCase("short");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("arrowdown");
    expect(app.accessibility(short("short"))?.expanded).toBe(true);
    await app.keyboard.press("escape");
    expect(app.accessibility(short("short"))?.expanded).toBe(false);
    expect(app.texts()).toContain(SAVED_VOICE);
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("arrowup");
    await app.keyboard.press("enter");
    expect(changed(app, "af_bella")).toBe(1);
    expect(app.accessibility(short("short"))?.expanded).toBe(false);
  });

  test("the long picker passes raw IDs through and keeps the saved value when selecting Custom", async () => {
    const app = await openCase("long");
    const choose = async (value: string) => {
      await app.press(long("long"));
      await app.press(byId("long", `long-${value}`));
      await app.waitFor(longSearch("long"), { state: "gone" });
    };
    for (const voice of ["custom", "$custom"]) {
      await choose(`list-voice:${voice}`);
      expect(changed(app, voice)).toBe(1);
      expect(app.texts()).toContain(voice);
      expect(app.count(input("long"))).toBe(0);
    }
    await choose("custom");
    expect(app.value(input("long"))).toBe("$custom");
    expect(changed(app, "$custom")).toBe(1);
  });

  test("the long picker starts with the first voices and Custom, and Enter selects the filtered voice", async () => {
    const app = await openCase("long-missing");
    expect(app.texts()).toContain("Custom…");
    await app.press(long("long-missing"));
    const search = longSearch("long-missing");
    await app.waitFor(search);
    const shown = app.texts().filter((text) => THOUSAND_VOICES.includes(text));
    // The list draws the rows in view and a few more, as many as their height allows.
    expect(shown.length).toBeGreaterThan(12);
    expect(shown).toEqual(THOUSAND_VOICES.slice(0, shown.length));
    expect(app.accessibility(byId("long-missing", "long-custom"))).toMatchObject({ name: "Custom…", disabled: false });
    await app.type(search, "VOICE_0987");
    expect(app.count("role:option")).toBe(1);
    expect(app.accessibility("role:option[voice_0987]")).toMatchObject({ name: THOUSAND_VOICES[987], disabled: false });
    await app.keyboard.press("enter");
    expect(changed(app, THOUSAND_VOICES[987])).toBe(1);
    expect(app.count(input("long-missing"))).toBe(0);
    expect(app.count(search)).toBe(0);
  });

  test("with no long-list matches, Custom stays available and Escape preserves the voice", async () => {
    const app = await openCase("long");
    await app.press(long("long"));
    const search = longSearch("long");
    await app.type(search, "no-such-voice");
    expect(app.texts()).toContain("No matching voices.");
    expect(app.count("role:option")).toBe(0);
    expect(app.accessibility(byId("long", "long-custom"))?.name).toBe("Custom…");
    await app.keyboard.press("escape");
    await app.waitFor(search, { state: "gone" });
    expect(app.texts()).toContain(SAVED_VOICE);
    expect(app.count(input("long"))).toBe(0);
    expect(changed(app, SAVED_VOICE)).toBe(0);
  });

  test("the hint opens from hover or keyboard and Escape closes without changing the voice", async () => {
    const app = await openCase("base");
    const info = `${byId("base")} >> role:button[More information]`;
    const hint = "text:Voice identifier supported by the server";
    expect(app.accessibility(info)).toMatchObject({ role: "button", name: "More information", disabled: false });
    await app.hover(info);
    await app.waitFor(hint);
    await app.hover(byId("base", "input"));
    await app.waitFor(hint, { state: "gone" });
    await app.keyboard.press("tab");
    await app.waitFor(hint);
    await app.keyboard.press("enter");
    await app.waitFor(hint, { state: "gone" });
    await app.keyboard.press("space");
    await app.waitFor(hint);
    await app.keyboard.press("escape");
    await app.waitFor(hint, { state: "gone" });
    expect(app.value(input("base"))).toBe(SAVED_VOICE);
    await app.press(info);
    await app.waitFor(hint);
    await app.press(info);
    await app.waitFor(hint, { state: "gone" });
  });

  test("the real Ukrainian locale changes names and status text without changing the saved voice", async () => {
    const app = await openUnit(UNIT);
    await app.press(byId("translate"));
    await app.waitUntil(() => app.accessibility(input("base"))?.name === "Голос");
    expect(app.value(input("base"))).toBe(SAVED_VOICE);
    expect(app.accessibility(action("rejected"))?.name).toBe("Повторити");
    expect(app.texts()).toContain("Сервер не прийняв запит. Можливо, йому потрібен ключ API або інший ключ.");
  });
});

import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";

test("Enter keeps the cursor in the voice name", async () => {
  await expectEnterKeepsCaret(await openUnit("compatible-voice-field", {}, { state: "base" }), "id:compatible-voice-field-base-input");
});
