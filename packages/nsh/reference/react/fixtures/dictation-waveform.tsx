import * as React from "react";

import { DictationWaveform } from "@/components/dictation/DictationWaveform";
import type { DictationLevelListener } from "@/lib/dictation/use-dictation-audio-source";

import { dictationWaveformStates, LEVEL_INTERVAL_MS, RESTART_STATE_ID } from "../../../src/ui/dictation-waveform.states";
import type { DictationWaveformState } from "../../../src/ui/dictation-waveform.states";
import { LogoProviders } from "./openchamber-logo";

function useLevelSource(state: DictationWaveformState) {
  const listeners = React.useRef(new Set<DictationLevelListener>());
  React.useEffect(() => {
    if (state.levels.length === 0) return;
    let step = 0;
    const timer = setInterval(() => {
      const level = state.levels[step % state.levels.length];
      step += 1;
      for (const listener of listeners.current) listener(level);
    }, LEVEL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [state.levels]);
  return React.useCallback((listener: DictationLevelListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
}

function StateFrame({ state, mounted }: { state: DictationWaveformState; mounted: boolean }) {
  const subscribeLevel = useLevelSource(state);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 32, display: "flex", alignItems: "center" }}>
      {mounted ? <span data-testid={state.id} style={{ display: "contents" }}><DictationWaveform subscribeLevel={subscribeLevel} className={state.class} /></span> : null}
    </div>
  );
}

function TagCanvases() {
  React.useLayoutEffect(() => {
    const tag = () => {
      for (const state of dictationWaveformStates) {
        const holder = document.querySelector(`[data-testid="${state.id}-frame"] > span`);
        const canvas = holder?.querySelector("canvas");
        if (!holder || !canvas) continue;
        holder.removeAttribute("data-testid");
        canvas.setAttribute("data-testid", state.id);
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function DictationWaveformFixture() {
  const [restartMounted, setRestartMounted] = React.useState(true);
  return (
    <LogoProviders>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <button type="button" data-testid="dictation-waveform-toggle" onClick={() => setRestartMounted((value) => !value)} style={{ all: "unset", fontSize: 12, lineHeight: "16px" }}>
          Toggle
        </button>
        {dictationWaveformStates.map((state) => (
          <StateFrame key={state.id} state={state} mounted={state.id !== RESTART_STATE_ID || restartMounted} />
        ))}
      </div>
      <TagCanvases />
    </LogoProviders>
  );
}
