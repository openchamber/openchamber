import type { ConfigStore } from "@/stores/config/types";
import type { DictationModelState, OpenCodeVoiceCatalog, VoicePreview, VoiceSettingsProps } from "./voice-types";

type VoiceSettingsState = {
  id: string;
  tab?: "recognition" | "speech";
  catalog?: OpenCodeVoiceCatalog;
  polling?: boolean;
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
  opencodeTtsModel: "",
  opencodeTtsVoice: "",
  sttOpencodeModel: "",
  sttCorrectTranscript: false,
  localTtsModelId: "kokoro-v1_0",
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
const sttOpenCode = { sttProvider: "opencode", sttOpencodeModel: "atlas/stt" } satisfies Partial<ConfigStore>;
const browserVoices = [{ name: "Français", lang: "fr-FR" }, { name: "English", lang: "en-GB" }, { name: "Unspecified", lang: "" }];
const sayStatus = { available: true, voices: [{ name: "Zoe", locale: "en-US" }, { name: "Alex", locale: "en-US" }, { name: "Alex", locale: "en-AU" }] };

const kokoro = { description: "Kokoro 1.0", languages: ["en", "es", "fr", "it", "ja"], speakers: ["af_alloy", "bm_lewis", "ff_siwis", "if_sara"] };
const catalog: OpenCodeVoiceCatalog = {
  status: "ready",
  speech: [{ id: "atlas/tts", name: "Atlas Speech", provider: "Atlas", voices: ["nova", "onyx"] }, { id: "lark/tts", name: "Lark", provider: "Lark Labs", voices: [] }],
  transcription: [{ id: "atlas/stt", name: "Atlas Listen", provider: "Atlas", voices: [] }],
};

export const voiceSettingsStates = [
  { id: "voice-settings-off", width: 760, config: {} },
  { id: "voice-settings-narrow", width: 360, isMobile: true, config: { ...localTts, dictationEnabled: true }, ttsModels: [model("kokoro-v1_0", { ...kokoro, installed: true })] },
  { id: "voice-settings-cards-opencode", config: { ...sttOpenCode, voiceProvider: "opencode", opencodeTtsModel: "atlas/tts", opencodeTtsVoice: "nova" }, catalog },
  { id: "voice-settings-dictation-local-empty", tab: "recognition", config: { dictationEnabled: true } },
  { id: "voice-settings-dictation-local-models", tab: "recognition", width: 830, config: { dictationEnabled: true, dictationAutoSend: true, sttLocalModel: "whisper-tiny-int8", sttLanguage: "uk" }, requestingId: "qwen3-asr-0.6b-int8", models: [
    model("parakeet-tdt-0.6b-v2-int8", { installed: true }),
    model("parakeet-ultra-int8", { downloading: true, downloadProgress: 38 }),
    model("parakeet-tdt-0.6b-v3-int8", { downloading: true }),
    model("whisper-large-v3-turbo-int8", { downloadError: "Disk quota exceeded" }),
  ] },
  { id: "voice-settings-dictation-ready", tab: "recognition", config: { sttLocalModel: "whisper-tiny-int8" }, models: [model("parakeet-tdt-0.6b-v2-int8", { installed: true })] },
  { id: "voice-settings-active-local-model", config: { dictationEnabled: true, sttLocalModel: "legacy" }, activeModel: "parakeet-ultra-int8" },
  { id: "voice-settings-dictation-server-empty", tab: "recognition", config: { ...customStt, sttServerUrl: "" } },
  { id: "voice-settings-dictation-server", tab: "recognition", config: customStt },
  { id: "voice-settings-dictation-opencode", tab: "recognition", config: sttOpenCode, catalog },
  { id: "voice-settings-browser-empty", config: browserTts, browserVoices: [] },
  { id: "voice-settings-browser", tab: "speech", config: browserTts, browserVoices },
  { id: "voice-settings-browser-preview", config: { ...browserTts, browserVoice: "English" }, browserVoices, preview: "browser" },
  { id: "voice-settings-local-empty", tab: "speech", config: localTts },
  { id: "voice-settings-local-models", tab: "speech", config: localTts, ttsModels: [
    model("kokoro-v1_0", { ...kokoro, installed: true }), model("supertonic-3", { description: "Supertonic 3", languages: ["en", "ko"], downloadBytes: 262_000_000 }),
    model("atlas", { description: "Atlas", languages: ["uk"] }), model("lark", { description: "Lark", downloading: true, downloadProgress: 48 }),
    model("swift", { description: "Swift", downloadError: "Download interrupted" }),
  ] },
  { id: "voice-settings-languages", config: localTts, ttsModels: [model("kokoro-v1_0", { ...kokoro, installed: true })] },
  { id: "voice-settings-polling", polling: true, config: localTts, ttsModels: [model("kokoro-v1_0", { ...kokoro, installed: true }), model("atlas", { description: "Atlas", downloading: true, downloadProgress: 5 }), model("lark", { description: "Lark" })] },
  { id: "voice-settings-openai-unavailable", tab: "speech", config: openAiTts },
  { id: "voice-settings-openai-configured", tab: "speech", config: openAiTts, openAiStatus: { available: true, enterpriseMode: false } },
  { id: "voice-settings-openai-key", tab: "speech", config: { ...openAiTts, voiceApiKeys: { ...voiceConfigDefaults.voiceApiKeys, openai: true } } },
  { id: "voice-settings-openai-enterprise", tab: "speech", config: openAiTts, openAiStatus: { available: true, enterpriseMode: true } },
  { id: "voice-settings-opencode", tab: "speech", config: { voiceProvider: "opencode", opencodeTtsModel: "atlas/tts", opencodeTtsVoice: "nova" }, catalog },
  { id: "voice-settings-opencode-failed", tab: "speech", config: { voiceProvider: "opencode", opencodeTtsModel: "atlas/tts" }, catalog: { status: "failed" } },
  { id: "voice-settings-custom-empty", tab: "speech", config: { ...customTts, openaiCompatibleUrl: "" } },
  { id: "voice-settings-custom", tab: "speech", config: customTts, voices: [{ id: "atlas", name: "Atlas" }, { id: "nova", name: "Nova" }] },
  { id: "voice-settings-custom-enterprise", tab: "speech", config: customTts, openAiStatus: { available: false, enterpriseMode: true } },
  { id: "voice-settings-say-empty", config: sayTts, sayStatus: { available: true, voices: [] } },
  { id: "voice-settings-say", config: sayTts, sayStatus },
  { id: "voice-settings-translated", tab: "recognition", locale: "uk", config: customStt },
  { id: "voice-settings-rtl", tab: "speech", width: 420, direction: "rtl", locale: "ar", config: customTts },
] satisfies VoiceSettingsState[];

export function voiceSettingsState(id: string | undefined): VoiceSettingsState {
  return voiceSettingsStates.find((state) => state.id === id) ?? voiceSettingsStates[0];
}
