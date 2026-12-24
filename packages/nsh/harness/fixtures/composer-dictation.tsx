import { host, signal, untracked, View } from "nsh";

import { ComposerDictation } from "../../src/ui/composer-dictation";
import type { ComposerDictationEngine, DictationStatus, DictationToggleRequest } from "../../src/ui/composer-dictation";
import {
  composerDictationClasses,
  composerDictationOverlayStates,
  composerDictationShortcut,
  composerDictationStates,
} from "../../src/ui/composer-dictation.states";
import type { ComposerDictationOverlayState } from "../../src/ui/composer-dictation.states";
import { probe } from "../probe";

const TRANSCRIPT = "transcript";
const aboveRecordingOverlay = "z-[60]";

function fixtureEngine(id: string, initial: ComposerDictationOverlayState["engine"]) {
  const status = signal<DictationStatus>(initial.status);
  const partialTranscript = signal(initial.partialTranscript ?? "");
  const error = signal<string | null>(initial.error ?? null);
  const listeners = new Set<(text: string) => void>();
  const emit = (text: string) => {
    for (const listener of listeners) listener(text);
  };
  const settle = (next: DictationStatus) => {
    status.set(next);
    if (next === "idle") {
      partialTranscript.set("");
      error.set(null);
    }
  };
  return (): ComposerDictationEngine => ({
    status: status(),
    partialTranscript: partialTranscript(),
    duration: initial.duration ?? 0,
    error: error(),
    errorReason: initial.errorReason ?? null,
    subscribeLevel: () => () => undefined,
    onTranscript: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    startDictation: () => {
      probe(`${id}:start`)();
      settle("recording");
    },
    confirmDictation: () => {
      probe(`${id}:confirm`)();
      settle("idle");
      emit(TRANSCRIPT);
    },
    cancelDictation: () => {
      probe(`${id}:cancel`)();
      settle("idle");
    },
    retryFailedDictation: () => {
      probe(`${id}:retry`)();
      settle("idle");
      emit(TRANSCRIPT);
    },
    acceptPartialTranscript: () => {
      probe(`${id}:acceptPartial`)();
      const text = untracked(partialTranscript);
      settle("idle");
      emit(text);
    },
    discardFailedDictation: () => {
      probe(`${id}:discard`)();
      settle("idle");
    },
  });
}

function Frame(props: {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  isMobile: boolean;
  disabled?: boolean;
  renderTrigger?: boolean;
  dictationEnabled?: boolean;
  engine: ComposerDictationOverlayState["engine"];
  downloadPercent?: number | null;
}) {
  const engine = fixtureEngine(props.id, props.engine);
  const toggle = signal<DictationToggleRequest | null>(null);
  const classes = props.isMobile ? composerDictationClasses.mobile : composerDictationClasses.desktop;
  return (
    <View testID={`${props.id}-frame`} class="relative flex-row items-center justify-end" style={{ width: props.width, height: props.height, direction: props.direction }}>
      <ComposerDictation
        testID={props.id}
        isMobile={props.isMobile}
        {...classes}
        disabled={props.disabled}
        renderTrigger={props.renderTrigger}
        radius={props.isMobile ? 20 : 12}
        dictation={engine()}
        supported
        dictationEnabled={props.dictationEnabled ?? true}
        dictationAutoSend={host.params.autoSend !== "0"}
        promptReadOnly={host.params.readOnly === "1"}
        selectingMessages={host.params.selecting === "1"}
        dictationShortcut={composerDictationShortcut}
        downloadPercent={props.downloadPercent}
        toggleRequest={toggle()}
        onInsert={(text) => probe(`${props.id}:insert:${text}`)()}
        onInsertAndSend={(text) => probe(`${props.id}:send:${text}`)()}
        onStart={probe(`${props.id}:onStart`)}
        onSendStart={probe(`${props.id}:onSendStart`)}
        onRecordingChange={(view) => probe(`${props.id}:recording:${view?.status ?? "none"}`)()}
      />
      <View
        testID={`${props.id}-toggle`}
        role="button"
        accessibilityLabel={`${props.id} toggle`}
        focusable={false}
        onPress={() => toggle.set({ id: (untracked(toggle)?.id ?? 0) + 1 })}
        class={`absolute start-0 top-0 ${aboveRecordingOverlay} size-px opacity-0`}
      />
      <View
        testID={`${props.id}-start-only`}
        role="button"
        accessibilityLabel={`${props.id} start only`}
        focusable={false}
        onPress={() => toggle.set({ id: (untracked(toggle)?.id ?? 0) + 1, startOnly: true })}
        class={`absolute start-px top-0 ${aboveRecordingOverlay} size-px opacity-0`}
      />
    </View>
  );
}

export function ComposerDictationFixture() {
  const overlays = host.params.overlay === "1";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {overlays
        ? composerDictationOverlayStates.map((state) => (
            <Frame
              id={state.id}
              width={state.width}
              height={state.height}
              direction={state.direction}
              isMobile={state.isMobile}
              dictationEnabled={state.dictationEnabled}
              engine={state.engine}
              downloadPercent={state.downloadPercent}
            />
          ))
        : composerDictationStates.map(({ id, width, height, direction, props }) => (
            <Frame id={id} width={width} height={height} direction={direction} {...props} engine={{ status: "idle" }} />
          ))}
    </View>
  );
}
