import type { ConfigStore } from "@/stores/config/types";
import type { DictationModelState, VoicePreview, VoiceSettingsProps } from "./voice-settings";

type VoiceSettingsState = {
  id: string;
  width?: number;
  direction?: "rtl";
  locale?: "uk" | "ar";
  config: Partial<ConfigStore>;
  isMobile?: boolean;
  models?: DictationModelState[];
  ttsModels?: DictationModelState[];
  requestingId?: string;
  sayStatus?: VoiceSettingsProps["sayStatus"];
  browserVoices?: VoiceSettingsProps["browserVoices"];
  openAiStatus?: VoiceSettingsProps["openAiStatus"];
  preview?: VoicePreview["provider"];
  activeModel?: string;
  voices?: { id: string; name: string }[];
};

const model = (id: string, patch: Partial<DictationModelState> = {}): DictationModelState => ({
  id, installed: false, downloading: false, downloadProgress: null, downloadError: null, ...patch,
});

export const voiceConfigDefaults = {
  dictationEnabled: false,
  dictationAutoSend: false,
  sttProvider: "local",
  sttLocalModel: "parakeet-tdt-0.6b-v2-int8",
  sttServerUrl: "",
  sttModel: "",
  sttEndpointPath: "",
  sttLanguage: "",
  showMessageTTSButtons: false,
  autoReadAloudEnabled: false,
  voiceProvider: "browser",
  speechRate: 1,
  speechPitch: 1,
  speechVolume: 0.75,
  sayVoice: "Alex",
  browserVoice: "",
  openaiVoice: "alloy",
  localTtsModelId: "kokoro-en-v0_19",
  localTtsVoiceId: 0,
  ttsFollowTextLanguage: true,
  openaiCompatibleUrl: "",
  openaiCompatibleVoice: "",
  openaiCompatibleTtsModel: "",
  openaiCompatibleTtsEndpointPath: "",
  ttsInputMode: "sanitized",
  ttsChunkedMode: false,
  voiceApiKeys: { openai: false, openaiCompatible: false, stt: false },
} satisfies Partial<ConfigStore>;

const localTts = { showMessageTTSButtons: true, voiceProvider: "local" } satisfies Partial<ConfigStore>;
const browserTts = { showMessageTTSButtons: true, voiceProvider: "browser" } satisfies Partial<ConfigStore>;
const openAiTts = { showMessageTTSButtons: true, voiceProvider: "openai" } satisfies Partial<ConfigStore>;
const sayTts = { showMessageTTSButtons: true, voiceProvider: "say" } satisfies Partial<ConfigStore>;
const customTts = { showMessageTTSButtons: true, voiceProvider: "openai-compatible", openaiCompatibleUrl: "https://speech.example/v1", openaiCompatibleVoice: "atlas", openaiCompatibleTtsEndpointPath: "/speech/v2" } satisfies Partial<ConfigStore>;
const customStt = { dictationEnabled: true, sttProvider: "openai-compatible", sttServerUrl: "https://transcription.example/v1", sttEndpointPath: "/transcribe/v2" } satisfies Partial<ConfigStore>;
const browserVoices = [{ name: "Français", lang: "fr-FR" }, { name: "English", lang: "en-GB" }, { name: "Unspecified", lang: "" }];
const sayStatus = { available: true, voices: [{ name: "Zoe", locale: "en-US" }, { name: "Alex", locale: "en-US" }, { name: "Alex", locale: "en-AU" }] };

export const voiceSettingsStates = [
  { id: "voice-settings-off", config: {} },
  { id: "voice-settings-dictation-local-empty", config: { dictationEnabled: true } },
  { id: "voice-settings-dictation-local-models", width: 830, config: { dictationEnabled: true, dictationAutoSend: true, sttLocalModel: "whisper-tiny-int8", sttLanguage: "uk" }, requestingId: "qwen3-asr-0.6b-int8", models: [
    model("parakeet-tdt-0.6b-v2-int8", { installed: true }),
    model("parakeet-ultra-int8", { downloading: true, downloadProgress: 38 }),
    model("parakeet-tdt-0.6b-v3-int8", { downloading: true }),
    model("whisper-large-v3-turbo-int8", { downloadError: "Disk quota exceeded" }),
  ] },
  { id: "voice-settings-active-local-model", config: { dictationEnabled: true, sttLocalModel: "legacy" }, activeModel: "parakeet-ultra-int8" },
  { id: "voice-settings-dictation-server-empty", config: { ...customStt, sttServerUrl: "" } },
  { id: "voice-settings-dictation-server", config: customStt },
  { id: "voice-settings-browser-empty", config: browserTts, browserVoices: [] },
  { id: "voice-settings-browser", config: browserTts, browserVoices },
  { id: "voice-settings-browser-preview", config: { ...browserTts, browserVoice: "English" }, browserVoices, preview: "browser" },
  { id: "voice-settings-auto-read-mobile", width: 360, isMobile: true, config: { autoReadAloudEnabled: true, ttsInputMode: "summarized" }, browserVoices },
  { id: "voice-settings-local-empty", config: localTts },
  { id: "voice-settings-local-models", config: { ...localTts, localTtsModelId: "kokoro-multi-lang-v1_1", localTtsVoiceId: 58 }, ttsModels: [
    model("kokoro-en-v0_19"), model("kokoro-multi-lang-v1_1", { installed: true }),
    model("atlas", { description: "Atlas" }), model("lark", { description: "Lark", downloading: true, downloadProgress: 48 }),
    model("swift", { description: "Swift", downloadError: "Download interrupted" }),
  ] },
  { id: "voice-settings-openai-unavailable", config: openAiTts },
  { id: "voice-settings-openai-configured", config: openAiTts, openAiStatus: { available: true, enterpriseMode: false } },
  { id: "voice-settings-openai-key", config: { ...openAiTts, voiceApiKeys: { ...voiceConfigDefaults.voiceApiKeys, openai: true } } },
  { id: "voice-settings-openai-enterprise", config: openAiTts, openAiStatus: { available: true, enterpriseMode: true } },
  { id: "voice-settings-custom-empty", config: { ...customTts, openaiCompatibleUrl: "" } },
  { id: "voice-settings-custom", config: customTts, voices: [{ id: "atlas", name: "Atlas" }, { id: "nova", name: "Nova" }] },
  { id: "voice-settings-custom-enterprise", config: customTts, openAiStatus: { available: false, enterpriseMode: true } },
  { id: "voice-settings-say-empty", config: sayTts, sayStatus: { available: true, voices: [] } },
  { id: "voice-settings-say", config: sayTts, sayStatus },
  { id: "voice-settings-narrow", width: 330, config: { ...customTts, ...customStt } },
  { id: "voice-settings-translated", locale: "uk", config: { ...localTts, ...customStt } },
  { id: "voice-settings-rtl", width: 420, direction: "rtl", locale: "ar", config: { ...customTts, ...customStt } },
] satisfies VoiceSettingsState[];

export function voiceSettingsState(id: string | undefined): VoiceSettingsState {
  return voiceSettingsStates.find((state) => state.id === id) ?? voiceSettingsStates[0];
}
