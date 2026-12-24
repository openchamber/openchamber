import type { DictationModelState, useLocalSttModels } from "@/hooks/useLocalSttModels";
import type { OpenCodeVoiceCatalog } from "@/hooks/useOpenCodeVoiceModels";
import type { SmallModelAvailability } from "@/stores/useSmallModelStore";

import type { CompatibleVoiceList } from "./compatible-voice-field";
import type { KeyProviderSupport } from "./key-provider-field";

export type { DictationModelState, OpenCodeVoiceCatalog };

export type LocalSpeechModels = Pick<ReturnType<typeof useLocalSttModels>, "models" | "recognition" | "activeModel" | "requestingId"> & {
  request: (modelId: string, method: "POST" | "DELETE", accepted?: boolean) => void;
};

type PreviewCommon = { text: string; voice: string };
export type VoicePreview =
  | ({ provider: "browser"; lang?: string; rate: number; pitch: number; volume: number } & PreviewCommon)
  | ({ provider: "say"; rate: number; language: string } & PreviewCommon)
  | ({ provider: "openai"; speed: number } & PreviewCommon)
  | ({ provider: "openai-compatible"; speed: number; baseURL: string; endpointPath?: string; model?: string; keyProvider?: string } & PreviewCommon)
  | { provider: "opencode"; text: string; model: string; voice?: string; playbackRate: number }
  | { provider: "local"; text: string; model: string; speakerId: number; speed: number; pitch: number; volume: number; language: string };

export type VoicePreviewPlayer = {
  playing: { provider: VoicePreview["provider"]; language: string } | null;
  localError: string | null;
  openCodeError: string | null;
  clearOpenCodeError: () => void;
  play: (request: VoicePreview) => void;
  stop: () => void;
};

export type SayVoice = { name: string; locale: string };

export type VoiceSettingsProps = {
  isMobile?: boolean;
  speechModels?: LocalSpeechModels;
  openCodeModels?: OpenCodeVoiceCatalog;
  reloadOpenCodeModels?: () => void;
  sayStatus?: { available: boolean; voices: SayVoice[] };
  browserVoices?: Array<{ name: string; lang: string }>;
  openAiStatus?: { available: boolean; enterpriseMode: boolean };
  preview?: VoicePreviewPlayer;
  voiceList?: { address: string; list: CompatibleVoiceList };
  onCompatibleAddressCommitted?: (address: string) => void;
  onSttAddressCommitted?: (address: string) => void;
  onVoiceKeySaved?: () => void;
  retryVoiceList?: () => void;
  sttKeySupport?: KeyProviderSupport;
  compatibleKeySupport?: KeyProviderSupport;
  approveSpeechServer?: (address: string) => Promise<boolean>;
  sttPrompt?: string;
  onSttPromptChange?: (prompt: string) => void;
  smallModel?: SmallModelAvailability;
  ensureSmallModel?: (directory?: string | null) => Promise<void>;
  testID?: string;
};
