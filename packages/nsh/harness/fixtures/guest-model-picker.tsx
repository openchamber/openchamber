import { host, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { GuestModelPicker } from "../../src/ui/guest-model-picker";
import {
  GUEST_MODEL_PICKER_CURRENT,
  GUEST_MODEL_PICKER_FRAME,
  GUEST_MODEL_PICKER_GUEST,
  guestModelPickerProviders,
  guestModelPickerStateOf,
} from "../../src/ui/guest-model-picker.states";
import { probe } from "../probe";

export function GuestModelPickerFixture() {
  const state = guestModelPickerStateOf(String(host.params.state ?? ""));
  useConfigStore.setState({ providers: guestModelPickerProviders });
  const cancelled = probe(`${state.id}-cancel`);
  const picked = probe(`${state.id}-pick`);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...GUEST_MODEL_PICKER_FRAME, direction: state.direction }}>
      <GuestModelPicker
        testID={state.id}
        request={{
          guestId: GUEST_MODEL_PICKER_GUEST,
          directory: state.directory,
          current: GUEST_MODEL_PICKER_CURRENT,
          settle: (model) => (model ? picked() : cancelled()),
        }}
        loadFailed={state.loadFailed}
        readiness={{ isReady: state.ready, isUnavailable: false }}
      />
    </View>
  );
}
