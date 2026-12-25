import { cleanup, computed, effect, inputModality, keymap, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent } from "nsh";
import type { DictationStatusActions, FieldRecording, FieldRecordingView } from "@/lib/dictation/fieldDictation";
import { useConfigStore } from "@/stores/useConfigStore";

import { isDictationCaptureSupported } from "../lib/dictation/capture-support";
import { fieldRecording, startFieldDictation } from "../lib/dictation/field-recording";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { DictationStatusControls } from "./dictation-status-controls";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type InlineDictationButtonProps = {
  fieldKey: string;
  panelKey: string;
  onTranscript: (text: string) => void;
  showFailureToast?: boolean;
  disabled?: boolean;
  buttonClassName: string;
  iconClassName?: string;
  statusClassName?: string;
  supported?: boolean;
  recording?: { view: FieldRecordingView; actions: DictationStatusActions | null };
  startFieldDictation?: (target: Pick<FieldRecording, "fieldKey" | "panelKey" | "insert" | "showFailureToast">) => void;
  testID?: string;
};

function StartButton(props: InlineDictationButtonProps) {
  const reason = signal<"hover" | "focus" | "hold" | null>(null);
  let pointer: { identifier: number; pageX: number; pageY: number } | undefined;
  let opening: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let suppressPress = false;
  const label = () => t("chat.dictation.start");

  const cancelHold = () => {
    clearTimeout(opening);
    pointer = undefined;
  };
  cleanup(() => {
    cancelHold();
    clearTimeout(closing);
  });
  effect(() => {
    if (reason() !== null) return keymap.bind("escape", () => reason.set(null), { when: "always" });
  });

  const begin = (event: GestureResponderEvent) => {
    if (event.pointerType === "mouse" || pointer) return;
    suppressPress = false;
    pointer = event;
    opening = setTimeout(() => {
      clearTimeout(closing);
      suppressPress = true;
      reason.set("hold");
    }, 600);
  };
  const move = (event: GestureResponderEvent) => {
    if (pointer?.identifier === event.identifier &&
      (Math.abs(pointer.pageX - event.pageX) > 10 || Math.abs(pointer.pageY - event.pageY) > 10)) cancelHold();
  };
  const end = (event: GestureResponderEvent) => {
    if (pointer?.identifier === event.identifier) cancelHold();
    if (reason() !== "hold") return;
    clearTimeout(closing);
    closing = setTimeout(() => {
      suppressPress = false;
      if (reason() === "hold") reason.set(null);
    }, 1600);
  };

  return (
    <View
      class="shrink-0 flex-row"
      onTouchStart={begin}
      onTouchMove={move}
      onTouchEnd={end}
      onTouchCancel={end}
      tooltip={
        <TooltipContent
          testID={props.testID ? `${props.testID}-tooltip` : undefined}
          side="top"
          sideOffset={6}
          open={reason() !== null}
          onOpenChange={(open) => {
            if (reason() === null || reason() === "hover") reason.set(open ? "hover" : null);
          }}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      }
    >
      <View
        testID={props.testID}
        role="button"
        disabled={props.disabled}
        focusable={!props.disabled}
        accessibilityLabel={label()}
        accessibilityState={{ disabled: props.disabled === true }}
        class={props.buttonClassName}
        onFocus={() => {
          if (inputModality() === "keyboard") reason.set("focus");
        }}
        onBlur={() => {
          if (reason() === "focus") reason.set(null);
        }}
        onPress={() => {
          if (suppressPress) {
            suppressPress = false;
            return;
          }
          if (props.disabled) return;
          reason.set(null);
          (props.startFieldDictation ?? startFieldDictation)({
            fieldKey: props.fieldKey,
            panelKey: props.panelKey,
            insert: props.onTranscript,
            showFailureToast: props.showFailureToast,
          });
        }}
      >
        <Icon name="mic" class={props.iconClassName ?? "h-4 w-4"} />
      </View>
    </View>
  );
}

export function InlineDictationButton(props: InlineDictationButtonProps) {
  const dictationEnabled = select(useConfigStore, (state) => state.dictationEnabled);
  const supported = () => props.supported ?? isDictationCaptureSupported();
  const own = fieldRecording(() => props.fieldKey);
  const recording = () => props.recording ?? own();
  const mode = computed(() => {
    if (!supported() || (!dictationEnabled() && !recording())) return "hidden";
    const status = recording()?.view.status ?? "idle";
    return status === "idle" ? "start" : "status";
  });

  return () => {
    if (mode() === "hidden") return null;
    if (mode() === "status") {
      const initial = untracked(recording);
      if (!initial) return null;
      return (
        <DictationStatusControls
          view={recording()?.view ?? initial.view}
          actions={recording()?.actions ?? null}
          buttonClassName={props.buttonClassName}
          iconClassName={props.iconClassName ?? "h-4 w-4"}
          statusClassName={props.statusClassName}
        />
      );
    }
    return <StartButton {...props} />;
  };
}
