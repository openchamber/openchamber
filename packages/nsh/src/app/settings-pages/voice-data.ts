import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { useCustomServerVoices } from "@/hooks/useCustomServerVoices";
import { useKeyProviders } from "@/hooks/useKeyProviders";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { approveKeyProvider, autoSelectedKeyProvider, markKeyProvidersStale, originOf } from "@/lib/voice/keyProviders";
import { approveSpeechServer } from "@/lib/voice/speechServerKey";
import { useConfigStore } from "@/stores/useConfigStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { DictationModelState, VoiceSettingsProps } from "../../ui/voice-settings";

const DOWNLOAD_POLL_MS = 2000;

const modelSchema = z.object({
  id: z.string(),
  description: z.string().optional(),
  installed: z.boolean(),
  downloading: z.boolean(),
  downloadProgress: z.number().nullable(),
  downloadError: z.string().nullable(),
});
const dictationStatusSchema = z.object({
  models: z.array(modelSchema).optional(),
  ttsModels: z.array(modelSchema).optional(),
  activeModel: z.string().nullable().optional(),
});
const ttsStatusSchema = z.object({ available: z.boolean().optional(), enterpriseMode: z.boolean().optional() });
const sayStatusSchema = z.object({
  available: z.boolean().optional(),
  voices: z.array(z.object({ name: z.string(), locale: z.string() })).optional(),
});

type ModelList = "models" | "ttsModels";

function modelStatus(list: ModelList, localModel: Accessor<string | null>) {
  const models = signal<DictationModelState[]>([]);
  const activeModelId = signal<string | null>(null);
  const requestingId = signal<string | null>(null);
  const revision = signal(0);
  const refresh = async () => {
    const runtime = getRuntimeKey();
    try {
      const model = untracked(localModel);
      const response = await runtimeFetch("/api/dictation/status", { query: model ? { provider: "local", localModel: model } : { provider: "local" } });
      if (!response.ok || runtime !== getRuntimeKey()) return;
      const data = dictationStatusSchema.safeParse(await response.json());
      if (!data.success) return;
      const next = data.data[list];
      if (next) models.set(next);
      activeModelId.set(data.data.activeModel ?? null);
    } catch {
      return;
    }
  };
  effect(() => {
    localModel();
    revision();
    void untracked(refresh);
  });
  cleanup(subscribeRuntimeEndpointChanged(() => revision.update((value) => value + 1)));
  effect(() => {
    if (!models().some((model) => model.downloading)) return;
    const timer = setInterval(() => void refresh(), DOWNLOAD_POLL_MS);
    return () => clearInterval(timer);
  });
  const request = (modelId: string, method: "POST" | "DELETE") => {
    requestingId.set(modelId);
    const path = method === "POST" ? `/api/dictation/models/${encodeURIComponent(modelId)}/download` : `/api/dictation/models/${encodeURIComponent(modelId)}`;
    void runtimeFetch(path, { method }).then(refresh, () => undefined).finally(() => requestingId.set(null));
  };
  return () => ({ models: models(), requestingId: requestingId(), request, activeModelId: activeModelId() });
}

function serverStatus<S extends z.ZodType, T>(path: string, schema: S, read: (data: z.infer<S>) => T, enabled: Accessor<boolean>) {
  const status = signal<T | null>(null);
  const revision = signal(0);
  cleanup(subscribeRuntimeEndpointChanged(() => revision.update((value) => value + 1)));
  effect(() => {
    revision();
    if (!enabled()) {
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

export function voiceSettingsData(): Accessor<VoiceSettingsProps> {
  const sttLocalModel = select(useConfigStore, (state) => state.sttLocalModel);
  const playback = select(useConfigStore, (state) => state.showMessageTTSButtons || state.autoReadAloudEnabled);
  const compatibleUrl = select(useConfigStore, (state) => state.openaiCompatibleUrl);
  const sttUrl = select(useConfigStore, (state) => state.sttServerUrl);
  const compatibleKeyProvider = select(useConfigStore, (state) => state.openaiCompatibleKeyProvider);
  const committedCompatible = signal(untracked(compatibleUrl));
  const committedStt = signal(untracked(sttUrl));
  const keyRevision = signal(0);

  const stt = modelStatus("models", sttLocalModel);
  const tts = modelStatus("ttsModels", () => null);
  const openAi = serverStatus("/api/tts/status", ttsStatusSchema, (data) => ({
    available: data.available === true,
    enterpriseMode: data.enterpriseMode === true,
  }), playback);
  const say = serverStatus("/api/tts/say/status", sayStatusSchema, (data) => ({
    available: data.available === true,
    voices: (data.voices ?? [])
      .filter((voice, index, all) => all.findIndex((other) => other.name === voice.name) === index)
      .sort((left, right) => left.name.localeCompare(right.name)),
  }), playback);

  const voices = useHook(() => useCustomServerVoices(compatibleUrl(), committedCompatible(), keyRevision(), compatibleKeyProvider()));
  const sttProviders = useHook(() => useKeyProviders(sttUrl(), committedStt()));
  const compatibleProviders = useHook(() => useKeyProviders(compatibleUrl(), committedCompatible()));
  const keySupport = { autoSelectedKeyProvider, originOf, approveKeyProvider, markKeyProvidersStale };

  return () => {
    const sttState = stt();
    const ttsState = tts();
    return {
      sttModels: sttState,
      localTtsModels: { models: ttsState.models, requestingId: ttsState.requestingId, request: ttsState.request },
      openAiStatus: openAi() ?? undefined,
      sayStatus: say() ?? undefined,
      voiceList: { address: committedCompatible().trim(), list: voices().list },
      retryVoiceList: () => voices().retry(),
      onCompatibleAddressCommitted: (address) => committedCompatible.set(address),
      onSttAddressCommitted: (address) => committedStt.set(address),
      onVoiceKeySaved: () => keyRevision.update((value) => value + 1),
      sttKeySupport: { ...keySupport, keyProviders: sttProviders() },
      compatibleKeySupport: { ...keySupport, keyProviders: compatibleProviders() },
      approveSpeechServer,
    };
  };
}
