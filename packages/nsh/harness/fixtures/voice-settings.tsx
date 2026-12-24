import { host, signal, View } from "nsh";
import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { VoiceSettings } from "../../src/ui/voice-settings";
import type { VoicePreview } from "../../src/ui/voice-settings";
import { voiceConfigDefaults, voiceSettingsState } from "../../src/ui/voice-settings.states";
import { probe } from "../probe";

export function VoiceSettingsFixture() {
  const state = voiceSettingsState(String(host.params.state ?? ""));
  const ready = signal(!state.locale);
  const committedAddress = signal(state.config.openaiCompatibleUrl ?? "");
  const playing = signal<VoicePreview["provider"] | null>(state.preview ?? null);
  useConfigStore.setState({ ...voiceConfigDefaults, ...state.config, refreshVoiceApiKeys: () => Promise.resolve() });
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const recordRequest = (kind: string) => (id: string, method: "POST" | "DELETE") => probe(`${kind}:${method}:${id}`)();
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground">
      {ready() ? (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width ?? 650, direction: state.direction ?? "ltr" }}>
          <VoiceSettings
            testID={state.id}
            isMobile={state.isMobile}
            browserVoices={state.browserVoices}
            sayStatus={state.sayStatus}
            openAiStatus={state.openAiStatus}
            sttModels={{ models: state.models ?? [], activeModelId: state.activeModel ?? null, requestingId: state.requestingId ?? null, request: recordRequest("stt") }}
            localTtsModels={{ models: state.ttsModels ?? [], requestingId: null, request: recordRequest("tts") }}
            preview={{
              playing: playing(), localError: null,
              play: (request) => { probe(`preview:${JSON.stringify(request)}`)(); playing.set(request.provider); },
              stop: () => { probe(`stop:${playing()}`)(); playing.set(null); },
            }}
            voiceList={state.voices?.length ? { address: committedAddress().trim(), list: { kind: "listed", voices: state.voices.map((voice) => voice.id) } } : undefined}
            onCompatibleAddressCommitted={(address) => { committedAddress.set(address); probe(`tts-commit:${address}`)(); }}
            onSttAddressCommitted={(address) => probe(`stt-commit:${address}`)()}
            retryVoiceList={probe("retry-voice-list")}
            approveSpeechServer={(address) => { probe(`approve:${address}`)(); return Promise.resolve(true); }}
          />
        </View>
      ) : null}
    </View>
  );
}
