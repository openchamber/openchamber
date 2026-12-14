import { cleanup, signal, Text, View } from "nsh";

import type { DictationLevelListener } from "@/lib/dictation/use-dictation-audio-source";
import { DictationWaveform } from "../../src/ui/dictation-waveform";
import { dictationWaveformStates, LEVEL_INTERVAL_MS, RESTART_STATE_ID } from "../../src/ui/dictation-waveform.states";
import type { DictationWaveformState } from "../../src/ui/dictation-waveform.states";
import { probe } from "../probe";

function levelSource(state: DictationWaveformState) {
  const listeners = new Set<DictationLevelListener>();
  let step = 0;
  const timer = state.levels.length > 0
    ? setInterval(() => {
      const level = state.levels[step % state.levels.length];
      step += 1;
      for (const listener of listeners) listener(level);
    }, LEVEL_INTERVAL_MS)
    : undefined;
  cleanup(() => clearInterval(timer));
  return (listener: DictationLevelListener) => {
    probe(`subscribe:${state.id}`)();
    listeners.add(listener);
    return () => {
      probe(`unsubscribe:${state.id}`)();
      listeners.delete(listener);
    };
  };
}

function StateFrame(props: { state: DictationWaveformState; mounted: () => boolean }) {
  const subscribeLevel = levelSource(props.state);
  const { id, width, direction } = props.state;
  return (
    <View testID={`${id}-frame`} class="h-8 flex-row items-center" style={{ width, direction }}>
      {props.mounted() ? <DictationWaveform testID={id} subscribeLevel={subscribeLevel} class={props.state.class} /> : null}
    </View>
  );
}

export function DictationWaveformFixture() {
  const restartMounted = signal(true);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View testID="dictation-waveform-toggle" role="button" onPress={() => restartMounted.set(!restartMounted())}>
        <Text class="text-[12px] leading-[16px]">Toggle</Text>
      </View>
      {dictationWaveformStates.map((state) => (
        <StateFrame state={state} mounted={() => state.id !== RESTART_STATE_ID || restartMounted()} />
      ))}
    </View>
  );
}
