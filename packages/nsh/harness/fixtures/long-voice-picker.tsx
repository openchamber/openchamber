import { signal, View } from "nsh";

import { LongVoicePicker } from "../../src/ui/long-voice-picker";
import { longVoicePickerStates } from "../../src/ui/long-voice-picker.states";
import type { LongVoicePickerState } from "../../src/ui/long-voice-picker.states";
import { probe } from "../probe";

function Picker(props: { state: LongVoicePickerState }) {
  const { id, width, direction } = props.state;
  const value = signal(props.state.props.value);
  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
      <LongVoicePicker
        testID={id}
        voices={props.state.props.voices}
        value={value()}
        triggerRef={() => undefined}
        onPick={(voice) => {
          probe(`${id}:onPick:${voice}`)();
          value.set(voice);
        }}
        onPickCustom={() => {
          probe(`${id}:onPickCustom`)();
          value.set(null);
        }}
      />
    </View>
  );
}

export function LongVoicePickerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {longVoicePickerStates.map((state) => <Picker state={state} />)}
    </View>
  );
}
