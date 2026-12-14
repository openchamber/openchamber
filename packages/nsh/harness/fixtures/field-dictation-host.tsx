import type { FieldRecording } from "@/lib/dictation/fieldDictation";
import { cleanup, host, platform, signal, View } from "nsh";

import { FieldDictationHost } from "../../src/ui/field-dictation-host";
import type { FieldDictationHostState } from "../../src/ui/field-dictation-host.states";
import { fieldDictationHostStates, heldTranscript } from "../../src/ui/field-dictation-host.states";
import { probe } from "../probe";

function Frame({ state }: { state: FieldDictationHostState }) {
  const { id, width, direction, props } = state;
  const resolved = signal(false);
  const deliveries = signal(0);
  const useLatestInsert = signal(false);
  let engineInsert: FieldRecording["insert"] | undefined;
  const insert = async (text: string) => {
    probe(`${id}-inserted:${text}`)();
    if (host.params.holdDelivery === "true" || host.params.state === "delivery-hold") {
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
    }
  };
  const deliver = async (text: string) => {
    deliveries.set(1);
    resolved.set(true);
    try {
      await insert(text);
      return text;
    } finally {
      deliveries.set(0);
    }
  };
  const recording: FieldRecording = {
    id: 1,
    fieldKey: id,
    panelKey: id,
    showFailureToast: props.showFailureToast,
    insert,
    view: { status: props.recording ? "recording" : "failed", duration: 1, error: props.error ?? null, errorReason: null, partialTranscript: props.partialTranscript ?? "" },
    actions: {
      startDictation: async () => {},
      confirmDictation: async () => null,
      cancelDictation: async () => {},
      subscribeLevel: () => () => {},
      discardFailedDictation: () => {
        probe(`${id}-discard`)();
        resolved.set(true);
      },
      acceptPartialTranscript: () => {
        probe(`${id}-accept`)();
        const text = props.partialTranscript?.trim() ?? "";
        void deliver(text);
        return text;
      },
      retryFailedDictation: () => {
        probe(`${id}-retry`)();
        return deliver(heldTranscript);
      },
    },
  };
  if (props.recording) {
    cleanup(host.on("field-host:update-target", () => useLatestInsert.set(true)));
    cleanup(host.on("field-host:deliver", () => engineInsert?.(heldTranscript)));
  }
  return (
    <View testID={id} style={{ width, direction }}>
      <FieldDictationHost
        testID={id}
        recordings={(props.error || props.recording) && !resolved() ? [useLatestInsert() ? {
          ...recording, insert: (text) => { probe(`${id}-updated:${text}`)(); },
        } : recording] : []}
        deliveries={deliveries()}
        mountRecording={(options) => {
          engineInsert = options.insert;
          probe(`${id}-mounted`)();
          return () => {
            engineInsert = undefined;
            probe(`${id}-released`)();
          };
        }}
        onRecordingsBusyChange={(busy) => probe(`${id}-${busy ? "busy" : "idle"}`)()}
      />
      {resolved() && deliveries() === 0 ? <View testID={`${id}-resolved`} class="h-px" /> : null}
    </View>
  );
}

export function FieldDictationHostFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {fieldDictationHostStates.map((state) => <Frame state={state} />)}
    </View>
  );
}
