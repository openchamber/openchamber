import { View } from "nsh";

import type { DictationStatusActions } from "@/lib/dictation/fieldDictation";

import { DictationStatusControls } from "../../src/ui/dictation-status-controls";
import { DICTATION_BUTTON_CLASS, dictationStatusControlsStates } from "../../src/ui/dictation-status-controls.states";
import { probe } from "../probe";

const actionsFor = (id: string): DictationStatusActions => ({
  finish: probe(`finish:${id}`),
  cancel: probe(`cancel:${id}`),
  retry: probe(`retry:${id}`),
  discard: probe(`discard:${id}`),
  acceptPartial: probe(`acceptPartial:${id}`),
  subscribeLevel: () => () => undefined,
});

export function DictationStatusControlsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {dictationStatusControlsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="min-h-7 flex-row items-center gap-1">
            <DictationStatusControls
              testID={state.id}
              view={state.view}
              actions={state.actions ? actionsFor(state.id) : null}
              buttonClassName={DICTATION_BUTTON_CLASS}
              iconClassName={state.iconClassName}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
