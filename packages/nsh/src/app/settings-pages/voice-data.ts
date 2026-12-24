import { cleanup, effect, platform, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { useCustomServerVoices } from "@/hooks/useCustomServerVoices";
import { useKeyProviders } from "@/hooks/useKeyProviders";
import { useLocalSttModels } from "@/hooks/useLocalSttModels";
import { useOpenCodeVoiceModels } from "@/hooks/useOpenCodeVoiceModels";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { approveKeyProvider, autoSelectedKeyProvider, markKeyProvidersStale, originOf } from "@/lib/voice/keyProviders";
import { approveSpeechServer } from "@/lib/voice/speechServerKey";
import { useConfigStore } from "@/stores/useConfigStore";
import { selectSmallModelAvailability, useSmallModelStore } from "@/stores/useSmallModelStore";
import { selectTranscriptionPrompt, setTranscriptionPrompt, useTranscriptionPromptStore } from "@/stores/useTranscriptionPromptStore";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { VoiceSettingsProps } from "../../ui/voice-types";
import { browserVoices, voicePreview } from "./voice-preview";

const ttsStatusSchema = z.object({ available: z.boolean().optional(), enterpriseMode: z.boolean().optional() });
const sayStatusSchema = z.object({
  available: z.boolean().optional(),
  voices: z.array(z.object({ name: z.string(), locale: z.string() })).optional(),
});

function serverStatus<S extends z.ZodType, T>(path: string, schema: S, read: (data: z.infer<S>) => T, request: Accessor<string | null>) {
  const status = signal<T | null>(null);
  const revision = signal(0);
  cleanup(subscribeRuntimeEndpointChanged(() => revision.update((value) => value + 1)));
  effect(() => {
    revision();
    if (request() === null) {
      status.set(null);
      return;
    }
    const abort = new AbortController();
    void runtimeFetch(path, { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) return null;
        const data = schema.safeParse(await response.json());
        return data.success ? read(data.data) : null;
      })
      .catch(() => null)
      .then((value) => { if (!abort.signal.aborted) status.set(value); });
    return () => abort.abort();
  });
  return status;
}

export function voiceSettingsData(): VoiceSettingsProps {
  const sttLocalModel = select(useConfigStore, (state) => state.sttLocalModel);
  const openAiRequest = select(useConfigStore, (state) => state.voiceProvider === "openai" || state.voiceProvider === "openai-compatible"
    ? `${state.voiceProvider}:${state.voiceApiKeys.openai}` : null);
  const compatibleUrl = select(useConfigStore, (state) => state.openaiCompatibleUrl);
  const sttUrl = select(useConfigStore, (state) => state.sttServerUrl);
  const compatibleKeyProvider = select(useConfigStore, (state) => state.openaiCompatibleKeyProvider);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const sttPrompt = select(useTranscriptionPromptStore, selectTranscriptionPrompt);
  const smallModel = select(useSmallModelStore, (state) => selectSmallModelAvailability(state, null));
  const committedCompatible = signal(untracked(compatibleUrl));
  const committedStt = signal(untracked(sttUrl));
  const keyRevision = signal(0);

  const speechModels = useHook(() => useLocalSttModels(sttLocalModel()));
  cleanup(subscribeRuntimeEndpointChanged(() => void untracked(speechModels).refresh()));
  const openCode = useHook(() => useOpenCodeVoiceModels());
  const openAi = serverStatus("/api/tts/status", ttsStatusSchema, (data) => ({
    available: data.available === true,
    enterpriseMode: data.enterpriseMode === true,
  }), openAiRequest);
  const say = serverStatus("/api/tts/say/status", sayStatusSchema, (data) => ({
    available: data.available === true,
    voices: (data.voices ?? [])
      .filter((voice, index, all) => all.findIndex((other) => other.name === voice.name) === index)
      .sort((left, right) => left.name.localeCompare(right.name)),
  }), () => "say");

  const voices = useHook(() => useCustomServerVoices(compatibleUrl(), committedCompatible(), keyRevision(), compatibleKeyProvider()));
  const sttProviders = useHook(() => useKeyProviders(sttUrl(), committedStt()));
  const compatibleProviders = useHook(() => useKeyProviders(compatibleUrl(), committedCompatible()));
  const keySupport = { autoSelectedKeyProvider, originOf, approveKeyProvider, markKeyProvidersStale };
  const pageVoices = browserVoices();

  return {
    get isMobile() { return isMobile(); },
    get speechModels() { return speechModels(); },
    get openCodeModels() { return openCode().catalog; },
    reloadOpenCodeModels: () => openCode().reload(),
    get openAiStatus() { return openAi() ?? undefined; },
    get sayStatus() { return say() ?? undefined; },
    get browserVoices() { return pageVoices(); },
    preview: platform.os === "web" ? voicePreview() : undefined,
    get voiceList() { return { address: committedCompatible().trim(), list: voices().list }; },
    retryVoiceList: () => voices().retry(),
    onCompatibleAddressCommitted: (address) => committedCompatible.set(address),
    onSttAddressCommitted: (address) => committedStt.set(address),
    onVoiceKeySaved: () => keyRevision.update((value) => value + 1),
    get sttKeySupport() { return { ...keySupport, keyProviders: sttProviders() }; },
    get compatibleKeySupport() { return { ...keySupport, keyProviders: compatibleProviders() }; },
    approveSpeechServer,
    get sttPrompt() { return sttPrompt(); },
    onSttPromptChange: setTranscriptionPrompt,
    get smallModel() { return smallModel(); },
    ensureSmallModel: (directory) => useSmallModelStore.getState().ensureFresh(directory),
  };
}
