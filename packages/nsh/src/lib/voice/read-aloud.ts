import { cleanup, platform, untracked } from "nsh";

import { usePlayMessageTTS, type PlayMessageTTSOptions } from "@/hooks/useMessageTTS";
import { isCurrentReading, stopActiveReading, stopReadingUnderKey, useActiveReadingKey } from "@/lib/voice/activeReading";
import { useConfigStore } from "@/stores/useConfigStore";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";

export function createReadAloud() {
  const web = platform.os === "web";
  const shown = select(useConfigStore, (state) => state.showMessageTTSButtons);
  const player = web ? useHook(() => usePlayMessageTTS()) : null;
  const activeKey = web ? useHook(() => useActiveReadingKey()) : null;
  let own: symbol | null = null;

  const play = (key: string, text: string, options?: PlayMessageTTSOptions) =>
    untracked(() => player?.()(key, text, options, (token) => { own = token; })) ?? Promise.resolve();
  const stopOwn = () => {
    if (own && isCurrentReading(own)) stopActiveReading();
    own = null;
  };
  cleanup(stopOwn);

  return {
    available: web,
    enabled: () => web && shown(),
    isReading: (key: string) => activeKey?.() === key,
    play,
    stop: stopReadingUnderKey,
    stopOwn,
  };
}
