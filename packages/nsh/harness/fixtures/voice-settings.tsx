import "../../src/host/locale";

import { cleanup, host, signal, View } from "nsh";
import { useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";
import { useLanguageVoices } from "@/lib/voice/languageVoices";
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
  const playing = signal<{ provider: VoicePreview["provider"]; language: string } | null>(state.preview ? { provider: state.preview, language: "" } : null);
  useVoiceTab.setState({ tab: state.tab ?? "voice" });
  useLanguageVoices.setState({ local: [], say: [] });
  useConfigStore.setState({ ...voiceConfigDefaults, ...state.config, refreshVoiceApiKeys: () => Promise.resolve() });
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const speechModels = signal(state.ttsModels ?? []);
  if (state.polling) {
    const timer = setInterval(() => {
      speechModels.update((models) => models.map((model) => ({ ...model })));
      probe("polled")();
    }, 100);
    cleanup(() => clearInterval(timer));
  }
  const speechIds = new Set((state.ttsModels ?? []).map((model) => model.id));
  const request = (id: string, method: "POST" | "DELETE", accepted = false) => probe(`${speechIds.has(id) ? "tts" : "stt"}:${method}:${id}${accepted ? ":accepted" : ""}`)();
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
            speechModels={{ models: speechModels(), recognition: state.models ?? [], activeModel: state.activeModel ?? null, requestingId: state.requestingId ?? null, request }}
            openCodeModels={state.catalog ?? { status: "unsupported" }}
            reloadOpenCodeModels={probe("reload-opencode")}
            preview={{
              playing: playing(), localError: null, openCodeError: null, clearOpenCodeError: probe("clear-opencode-error"),
              play: (request) => { probe(`preview:${JSON.stringify(request)}`)(); playing.set({ provider: request.provider, language: "language" in request ? request.language : "" }); },
              stop: () => { probe(`stop:${playing()?.provider}`)(); playing.set(null); },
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
