import { cleanup, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { disposePreviewAudio } from "@/components/sections/openchamber/voicePreviewAudio";
import { useLocalTTS } from "@/hooks/useLocalTTS";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { browserVoiceService } from "@/lib/voice/browserVoiceService";
import { startFocusedReading } from "@/lib/voice/readingAudioFocus";

import { useHook } from "../../state/hooks/use-hook";
import type { VoicePreview, VoicePreviewPlayer, VoiceSettingsProps } from "../../ui/voice-types";

type Reading = ReturnType<typeof startFocusedReading>;
type BrowserVoice = NonNullable<VoiceSettingsProps["browserVoices"]>[number];
type ServerPreview = Exclude<VoicePreview, { provider: "browser" | "local" }>;

declare global {
  interface HTMLAudioElement {
    onended: (() => void) | null;
    onerror: (() => void) | null;
    playbackRate: number;
    play(): Promise<void>;
    pause(): void;
  }

  var Audio: new (url: string) => HTMLAudioElement;
  var speechSynthesis: {
    getVoices(): BrowserVoice[];
    addEventListener(event: "voiceschanged", listener: () => void): void;
    removeEventListener(event: "voiceschanged", listener: () => void): void;
  };
}

const failureSchema = z.object({ error: z.string() });

function serverRequest(request: ServerPreview) {
  switch (request.provider) {
    case "say": return { path: "/api/tts/say/speak", body: { text: request.text, voice: request.voice, rate: request.rate }, playbackRate: 1 };
    case "opencode": return { path: "/api/voice/opencode/speech", body: { text: request.text, model: request.model, voice: request.voice }, playbackRate: request.playbackRate };
    case "openai": return { path: "/api/tts/speak", body: { text: request.text, voice: request.voice, speed: request.speed }, playbackRate: 1 };
    case "openai-compatible": {
      const { provider: _provider, ...body } = request;
      return { path: "/api/tts/speak", body, playbackRate: 1 };
    }
  }
}

export function browserVoices(): Accessor<BrowserVoice[]> {
  const voices = signal<BrowserVoice[]>([]);
  if (!("speechSynthesis" in window)) return voices;
  let open = true;
  const synthesis = window.speechSynthesis;
  const show = () => { if (open) voices.set(synthesis.getVoices()); };
  void browserVoiceService.waitForVoices().then((found) => { if (open) voices.set(found); });
  synthesis.addEventListener("voiceschanged", show);
  cleanup(() => {
    open = false;
    synthesis.removeEventListener("voiceschanged", show);
  });
  return voices;
}

export function voicePreview(): VoicePreviewPlayer {
  const local = useHook(() => useLocalTTS());
  const playing = signal<VoicePreviewPlayer["playing"]>(null);
  const openCodeError = signal<string | null>(null);
  let current: Reading | null = null;

  const begin = (request: VoicePreview, stopPlayback: () => void) => {
    const reading = startFocusedReading("voice-settings-preview", () => {
      stopPlayback();
      if (current !== reading) return;
      current = null;
      playing.set(null);
    });
    current = reading;
    playing.set({ provider: request.provider, language: "language" in request ? request.language : "" });
    const finish = () => {
      reading.finish();
      if (current !== reading) return;
      current = null;
      playing.set(null);
    };
    return { reading, finish };
  };

  const playLocal = (request: Extract<VoicePreview, { provider: "local" }>) => {
    const { speak, stop } = untracked(local);
    const { reading, finish } = begin(request, stop);
    void speak(request.text, {
      model: request.model,
      speakerId: request.speakerId,
      speed: request.speed,
      pitch: request.pitch,
      volume: request.volume,
      beforePlayback: reading.beforePlayback,
      onEnd: finish,
      onError: finish,
    });
  };

  const playBrowser = async (request: Extract<VoicePreview, { provider: "browser" }>) => {
    const { reading, finish } = begin(request, () => browserVoiceService.cancelSpeech());
    try {
      await browserVoiceService.speakText(request.text, request.lang ?? navigator.language, finish, {
        rate: request.rate,
        pitch: request.pitch,
        volume: request.volume,
        voiceName: request.voice || undefined,
        beforePlayback: reading.beforePlayback,
        onError: finish,
      });
    } catch {
      finish();
    }
  };

  const playServer = async (request: ServerPreview) => {
    let player: HTMLAudioElement | null = null;
    let started = false;
    let interruption = 0;
    const abort = new AbortController();
    const { reading, finish: finishReading } = begin(request, () => {
      abort.abort();
      disposePreviewAudio(player);
    });
    const finish = () => {
      finishReading();
      disposePreviewAudio(player);
    };
    try {
      const { path, body, playbackRate } = serverRequest(request);
      const response = await runtimeFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      if (!response.ok) {
        const failure = failureSchema.safeParse(await response.json().catch(() => null));
        throw new Error(failure.data?.error ?? "Preview failed");
      }
      const blob = await response.blob();
      if (abort.signal.aborted) return;
      const audio = new Audio(URL.createObjectURL(blob));
      audio.playbackRate = playbackRate;
      player = audio;
      audio.onended = finish;
      audio.onerror = finish;
      const play = async () => {
        const attempt = interruption;
        try {
          await audio.play();
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError" && attempt !== interruption) return;
          throw error;
        }
      };
      await reading.beforePlayback({
        pause: () => { interruption += 1; audio.pause(); },
        resume: async () => { if (started) await play(); },
      });
      started = true;
      await play();
    } catch (error) {
      const wasCurrent = current === reading;
      finish();
      if (wasCurrent && request.provider === "opencode") openCodeError.set(error instanceof Error ? error.message : String(error));
    }
  };

  const stop = () => current?.stop();
  cleanup(stop);

  return {
    get playing() { return playing(); },
    get localError() { return local().error; },
    get openCodeError() { return openCodeError(); },
    clearOpenCodeError: () => openCodeError.set(null),
    play(request) {
      switch (request.provider) {
        case "local": return playLocal(request);
        case "browser": return void playBrowser(request);
        case "opencode": openCodeError.set(null);
      }
      void playServer(request);
    },
    stop,
  };
}
