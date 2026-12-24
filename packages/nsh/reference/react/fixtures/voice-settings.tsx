import { useLayoutEffect, useState } from "react";

import { VoiceSettings } from "@/components/sections/openchamber/VoiceSettings";
import { useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";

import { voiceConfigDefaults, voiceSettingsState } from "../../../src/ui/voice-settings.states";
import { Tagger } from "./tag";

function prepare(state: ReturnType<typeof voiceSettingsState>) {
  const config = { ...voiceConfigDefaults, ...state.config };
  useConfigStore.setState(config);
  useVoiceTab.setState({ tab: state.tab ?? "voice" });
  if (state.isMobile) window.__OPENCHAMBER_SURFACE__ = "mobile";
  const speech = window.speechSynthesis;
  if (speech) {
    const voices: SpeechSynthesisVoice[] = (state.browserVoices ?? []).map((voice) => ({ ...voice, voiceURI: voice.name, default: false, localService: true }));
    Object.defineProperty(speech, "getVoices", { configurable: true, value: () => voices });
    Object.defineProperty(speech, "speak", { configurable: true, value: () => undefined });
  }
  const fetchReal = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
    switch (path) {
      case "/api/dictation/status":
        return Response.json({ models: state.models ?? [], activeModel: state.activeModel ?? null, ttsModels: state.ttsModels ?? [] });
      case "/api/tts/status":
        return Response.json(state.openAiStatus ?? { available: false, enterpriseMode: false });
      case "/api/tts/say/status":
        return Response.json(state.sayStatus ?? { available: false, voices: [] });
      case "/api/voice/opencode/models":
        return state.catalog?.status === "failed" || state.catalog?.status === "loading" ? new Response(null, { status: 503 })
          : state.catalog ? Response.json(state.catalog) : new Response(null, { status: 404 });
      case "/api/voice/keys":
        return Response.json(config.voiceApiKeys);
      case "/api/tts/voices":
        return Response.json({ voices: state.voices?.map((voice) => voice.id) ?? [] });
      case "/api/voice/key-providers":
        return Response.json({ providers: [] });
      case "/api/tts/voices/approval":
        return Response.json({ approved: true });
      default:
        if (state.requestingId && path === `/api/dictation/models/${state.requestingId}/download`) return new Promise<Response>(() => undefined);
        if (path.startsWith("/api/")) return new Response(null, { status: 503 });
        return fetchReal(input, init);
    }
  };
  return state.locale ? useI18nStore.getState().setLocale(state.locale) : Promise.resolve(true);
}

const tagControls = (root: HTMLElement) => {
  const frame = root.querySelector<HTMLElement>("[data-voice-settings-state]");
  if (!frame?.dataset.voiceSettingsState) return;
  const id = frame.dataset.voiceSettingsState;
  const selectors = {
    "stt-url": 'input[placeholder="http://localhost:8001/v1"]',
    "tts-url": 'input[placeholder="http://localhost:8880/v1"]',
    "stt-endpoint": '[data-settings-item="voice.stt-endpoint-path"] input',
    "tts-endpoint": '[data-settings-item="voice.tts-endpoint-path"] input',
    "speech-rate": 'input[type="range"][aria-label="Speech rate"]',
    "speech-pitch": 'input[type="range"][aria-label="Speech pitch"]',
    "speech-volume": 'input[type="range"][aria-label="Speech volume"]',
    preview: 'button[aria-label="Preview"]',
  };
  for (const [part, selector] of Object.entries(selectors)) frame.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
};

export function VoiceSettingsFixture() {
  const state = voiceSettingsState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => { void prepare(state).then(() => setReady(true)); }, [state]);
  useLayoutEffect(() => {
    if (!ready || !state.preview) return;
    const frame = document.querySelector(`[data-voice-settings-state="${state.id}"]`);
    if (!frame) return;
    const startPreview = () => {
      const preview = frame.querySelector<HTMLButtonElement>('button[aria-label="Preview"]');
      if (!preview) return;
      observer.disconnect();
      preview.click();
    };
    const observer = new MutationObserver(startPreview);
    observer.observe(frame, { childList: true, subtree: true });
    startPreview();
    return () => observer.disconnect();
  }, [ready, state]);
  useLayoutEffect(() => {
    if (!ready || !state.requestingId) return;
    const frame = document.querySelector(`[data-voice-settings-state="${state.id}"]`);
    frame?.querySelector<HTMLButtonElement>('button[aria-label^="Download: Qwen"]')?.click();
  }, [ready, state]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagControls} />
        <div style={{ padding: 16 }}>
          {ready ? (
            <div data-testid={`${state.id}-frame`} dir={state.direction ?? "ltr"} style={{ width: state.width ?? 650, containerType: "inline-size" }}>
              <div data-voice-settings-state={state.id} data-testid={state.id}><VoiceSettings /></div>
            </div>
          ) : null}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
