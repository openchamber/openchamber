import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectChoiceKeepsFocus } from "../helpers/chip-focus";
import { PROBE_KEY } from "../../harness/probe";
import { voiceSettingsStates } from "../../src/ui/voice-settings.states";
import reactDark from "../../units/voice-settings/react.dark.layout.json";
import reactLight from "../../units/voice-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (state: string) => openUnit("voice-settings", {}, { state: `voice-settings-${state}` });

describe("VoiceSettings", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the reference has a rendered settings page of the same height and fill, ${colorScheme}`, async () => {
      const ids = new Set(voiceSettingsStates.map((state) => String(state.id)));
      const references = react.nodes.filter((node: { testID: string | null }) => node.testID && ids.has(node.testID));
      expect(references.length).toBeGreaterThan(0);
      for (const reference of references) {
        const state = reference.testID ?? "voice-settings-off";
        const app = await openUnit("voice-settings", { colorScheme }, { state });
        expectReactBox({ id: state, height: app.layout(`id:${state}`)?.height }, { id: state, height: reference.bounds.height });
        expectReactBox({ id: state, fill: app.viewStyle(`id:${state}`)?.backgroundColor ?? null }, {
          id: state, fill: reference.background,
        });
      }
    });
  }

  test("configured speech and transcription paths render in separate controls", async () => {
    const app = await open("narrow");
    expect(app.value("id:voice-settings-narrow-tts-endpoint >> label:Endpoint path")).toBe("/speech/v2");
    expect(app.value("id:voice-settings-narrow-stt-endpoint >> label:Endpoint path")).toBe("/transcribe/v2");
    const local = await open("dictation-local-empty");
    expect(local.count("id:voice-settings-dictation-local-empty-stt-endpoint")).toBe(0);
  });

  test("preview sends the current endpoint, model, voice, and speed and approves the committed address", async () => {
    const app = await open("custom");
    const address = "https://speech.example/v1";
    await app.press("id:voice-settings-custom-preview");
    expect(probeCount(app, `approve:${address}`)).toBe(1);
    const calls = app.storage()[PROBE_KEY]?.split("\n") ?? [];
    const request = calls.find((call) => call.startsWith("preview:"));
    expect(request).toContain('"provider":"openai-compatible"');
    expect(request).toContain('"voice":"atlas"');
    expect(request).toContain('"speed":1');
    expect(request).toContain(`"baseURL":"${address}"`);
    expect(request).toContain('"endpointPath":"/speech/v2"');
    await app.press("id:voice-settings-custom-preview");
    expect(probeCount(app, "stop:openai-compatible")).toBe(1);
  });

  test("an empty custom address disables Preview", async () => {
    const app = await open("custom-empty");
    expect(app.enabled("id:voice-settings-custom-empty-preview")).toBe(false);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain("approve:");
  });

  test("editing the address drops the listed voice until the address is committed", async () => {
    const app = await open("custom");
    const address = "id:voice-settings-custom-tts-url";
    expect(app.count("id:voice-settings-custom-compatible-voice-select")).toBe(1);
    await app.type(address, "/new");
    expect(app.count("id:voice-settings-custom-compatible-voice-select")).toBe(0);
    await app.submit(address);
    expect(app.count("id:voice-settings-custom-compatible-voice-select")).toBe(1);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain("approve:");
  });

  test("model controls hand the exact model and operation to the runtime", async () => {
    const app = await open("dictation-local-models");
    const prefix = "voice-settings-dictation-local-models-stt-model";
    await app.press(`id:${prefix}-parakeet-tdt-0.6b-v2-int8-download`);
    await app.press(`id:${prefix}-whisper-tiny-int8-download`);
    expect(probeCount(app, "stt:DELETE:parakeet-tdt-0.6b-v2-int8")).toBe(1);
    expect(probeCount(app, "stt:POST:whisper-tiny-int8")).toBe(1);
    expect(app.enabled(`id:${prefix}-qwen3-asr-0.6b-int8-download`)).toBe(false);
    expect(app.texts()).toContain("Disk quota exceeded");
    expect(app.texts()).toContain("38%");
  });

  test("available local voice downloads can be filtered by description", async () => {
    const app = await open("local-models");
    const list = "id:voice-settings-local-models-tts-models";
    await app.press(list);
    await app.type(`${list}-filter`, "tla");
    expect(app.texts()).toContain("Atlas");
    await app.type(`${list}-filter`, "x");
    expect(app.texts()).not.toContain("Atlas");
  });

  test("Stop is routed to the active preview provider", async () => {
    const app = await open("browser-preview");
    await app.press("id:voice-settings-browser-preview-preview");
    expect(probeCount(app, "stop:browser")).toBe(1);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain('"provider":"browser"');
  });

  test("OpenAI shows a voice selector only when the runtime makes it available", async () => {
    const configured = await open("openai-configured");
    expect(configured.count("id:voice-settings-openai-configured-voice")).toBe(1);
    const blocked = await open("openai-enterprise");
    expect(blocked.count("id:voice-settings-openai-enterprise-voice")).toBe(0);
  });

  test("the spoken language field keeps the caret between two edits", async () => {
    const app = await open("dictation-local-models");
    const field = "id:voice-settings-dictation-local-models-language";
    await app.type(field, "german");
    await app.keyboard.press("backspace");
    await app.keyboard.press("backspace");
    expect(app.value(field)).toBe("ukgerm");
  });

  for (const [name, state, from, to, tabsToTarget] of [
    ["speech recognition provider", "dictation-local-empty", "stt-provider-chip-local", "stt-provider-chip-openai-compatible", 8],
    ["voice provider", "browser", "tts-provider-chip-browser", "tts-provider-chip-local", 13],
    ["spoken text", "browser", "input-mode-chip-sanitized", "input-mode-chip-raw", 22],
  ] as const) {
    test(`Space and Enter on a ${name} keep the focus on it`, async () => {
      const app = await open(state);
      const chip = (id: string) => `id:voice-settings-${state}-${id}`;
      await expectChoiceKeepsFocus(app, { from: chip(from), to: chip(to), tabsToTarget });
    });
  }
});
