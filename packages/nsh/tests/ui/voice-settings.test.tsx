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

  test("each card leads to its own page and Voice leads back", async () => {
    const app = await open("off");
    const id = (part: string) => `id:voice-settings-off-${part}`;
    await app.press(id("input-manage"));
    expect(app.count(id("stt-provider"))).toBe(1);
    await app.press(id("back"));
    await app.press(id("output-manage"));
    expect(app.count(id("tts-provider"))).toBe(1);
    expect(app.count(id("stt-provider"))).toBe(0);
    await app.press(id("back"));
    expect(app.count(id("read-aloud"))).toBe(1);
  });

  test("the first page switches dictation and playback without opening a subpage", async () => {
    const app = await open("off");
    for (const part of ["dictation", "dictation-auto-send", "read-aloud", "auto-read-aloud"]) {
      const control = `id:voice-settings-off-${part}`;
      expect(String(app.accessibility(control)?.checked)).toBe("false");
      await app.press(control);
      expect(String(app.accessibility(control)?.checked)).toBe("true");
    }
  });

  test("a voice can be given to one language, heard and removed", async () => {
    const app = await open("languages");
    const list = "id:voice-settings-languages-languages";
    await app.press(`${list}-add-trigger`);
    await app.press("text:French");
    expect(app.count(`${list}-fr`)).toBe(1);
    expect(app.count(`${list}-fr-preview`)).toBe(0);
    await app.press(`${list}-fr-voice-trigger`);
    await app.press("text:Siwis · Kokoro 1.0 · French");
    await app.press(`${list}-fr-preview`);
    const request = (app.storage()[PROBE_KEY]?.split("\n") ?? []).find((call) => call.startsWith("preview:"));
    expect(request).toContain('"provider":"local"');
    expect(request).toContain('"speakerId":2');
    expect(request).toContain('"language":"fr"');
    expect(request).toContain("J’ai trouvé le problème");
    await app.press(`${list}-fr-remove`);
    expect(app.count(`${list}-fr`)).toBe(0);
  });

  test("OpenCode is offered only when the runtime has it, and a new model brings its first voice", async () => {
    const without = await open("browser");
    expect(without.count("id:voice-settings-browser-tts-provider-chip-opencode")).toBe(0);
    const app = await open("opencode");
    const id = (part: string) => `id:voice-settings-opencode-${part}`;
    expect(app.count(id("tts-provider-chip-opencode"))).toBe(1);
    expect(app.count(id("opencode-voice-input"))).toBe(0);
    await app.press(id("preview"));
    const request = (app.storage()[PROBE_KEY]?.split("\n") ?? []).find((call) => call.startsWith("preview:"));
    expect(request).toContain('"provider":"opencode"');
    expect(request).toContain('"model":"atlas/tts"');
    expect(request).toContain('"voice":"nova"');
    await app.press(id("tts-opencode-model"));
    await app.press(`${id("tts-opencode-model")}-item-lark/tts`);
    expect(app.count(id("opencode-voice-input"))).toBe(1);
    expect(probeCount(app, "clear-opencode-error")).toBe(1);
  });

  test("choosing a voice keeps the focus on its list", async () => {
    const app = await open("browser");
    for (let step = 0; step < 7; step += 1) await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.press("text:English (en-GB)");
    await app.waitUntil(() => app.count("text:Français (fr-FR)") === 0);
    await app.keyboard.press("space");
    expect(app.count("text:Français (fr-FR)")).toBe(1);
  });

  test("an open list keeps its search, and a button its focus, while a download is polled", async () => {
    const app = await open("polling");
    const polled = async () => {
      const before = probeCount(app, "polled");
      await app.waitUntil(() => probeCount(app, "polled") > before + 2);
    };
    const add = "id:voice-settings-polling-languages-add";
    await app.press(`${add}-trigger`);
    await app.type(`${add}-list-root`, "fre");
    await polled();
    expect(app.count("text:French")).toBe(1);
    expect(app.count("text:Italian")).toBe(0);
    await app.press("text:French");
    await app.press("id:voice-settings-polling-output-manage");
    await app.type("id:voice-settings-polling-tts-models-filter", "kok");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await polled();
    await app.keyboard.press("space");
    expect(probeCount(app, "tts:DELETE:kokoro-v1_0")).toBe(1);
  });

  test("a failed OpenCode list can be asked for again", async () => {
    const app = await open("opencode-failed");
    expect(app.enabled("id:voice-settings-opencode-failed-preview")).toBe(false);
    await app.press("id:voice-settings-opencode-failed-tts-opencode-model-retry");
    expect(probeCount(app, "reload-opencode")).toBe(1);
  });

  test("OpenCode transcription asks for a language and a prompt", async () => {
    const app = await open("dictation-opencode");
    expect(app.count("id:voice-settings-dictation-opencode-stt-opencode-model")).toBe(1);
    expect(app.count("id:voice-settings-dictation-opencode-language")).toBe(1);
    expect(app.count("id:voice-settings-dictation-opencode-prompt")).toBe(1);
  });

  test("Supertonic downloads only after its license is accepted", async () => {
    const app = await open("local-models");
    const model = "id:voice-settings-local-models-tts-models-supertonic-3";
    await app.press(`${model}-download`);
    expect(app.enabled(`${model}-download`)).toBe(false);
    await app.press(`${model}-license-row`);
    await app.press(`${model}-download`);
    expect(probeCount(app, "tts:POST:supertonic-3:accepted")).toBe(1);
  });

  test("a row opens to its languages and stays open while the list is filtered", async () => {
    const app = await open("local-models");
    const list = "id:voice-settings-local-models-tts-models";
    await app.press(`${list}-kokoro-v1_0-row`);
    expect(app.accessibility(`${list}-kokoro-v1_0-row`)?.expanded).toBeTruthy();
    await app.type(`${list}-filter`, "kok");
    expect(app.accessibility(`${list}-kokoro-v1_0-row`)?.expanded).toBeTruthy();
    expect(app.count(`${list}-atlas-row`)).toBe(0);
  });

  test("configured speech and transcription paths render in separate controls", async () => {
    const speech = await open("custom");
    expect(speech.value("id:voice-settings-custom-tts-endpoint >> label:Endpoint path")).toBe("/speech/v2");
    const server = await open("dictation-server");
    expect(server.value("id:voice-settings-dictation-server-stt-endpoint >> label:Endpoint path")).toBe("/transcribe/v2");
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
    const app = await open("dictation-ready");
    const prefix = "voice-settings-dictation-ready-stt-models";
    await app.press(`id:${prefix}-parakeet-tdt-0.6b-v2-int8-download`);
    await app.press(`id:${prefix}-whisper-tiny-int8-download`);
    expect(probeCount(app, "stt:DELETE:parakeet-tdt-0.6b-v2-int8")).toBe(1);
    expect(probeCount(app, "stt:POST:whisper-tiny-int8")).toBe(1);
    const busy = await open("dictation-local-models");
    expect(busy.enabled("id:voice-settings-dictation-local-models-stt-models-whisper-tiny-int8-download")).toBe(false);
    expect(busy.texts()).toContain("Disk quota exceeded");
    expect(busy.texts()).toContain("38%");
  });

  test("available local voice downloads can be filtered by description", async () => {
    const app = await open("local-models");
    const list = "id:voice-settings-local-models-tts-models";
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
    ["speech recognition provider", "dictation-local-empty", "stt-provider-chip-local", "stt-provider-chip-openai-compatible", 4],
    ["voice provider", "browser", "tts-provider-chip-browser", "tts-provider-chip-local", 4],
    ["spoken text", "browser", "input-mode-chip-sanitized", "input-mode-chip-raw", 10],
  ] as const) {
    test(`Space and Enter on a ${name} keep the focus on it`, async () => {
      const app = await open(state);
      const chip = (id: string) => `id:voice-settings-${state}-${id}`;
      await expectChoiceKeepsFocus(app, { from: chip(from), to: chip(to), tabsToTarget });
    });
  }
});
