import { Text, View } from "nsh";

import { GuestIcon, GuestIconMask } from "../../src/ui/guest-rail-icon";
import { guestRailIconStates } from "../../src/ui/guest-rail-icon.states";

export function GuestIconMaskFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {guestRailIconStates.map((state) => (
        <View
          testID={`${state.id}-frame`}
          class="flex-row items-center gap-2"
          style={{ width: state.width, direction: state.direction }}
        >
          {state.component === "mask"
            ? <GuestIconMask testID={state.id} {...state.props} />
            : <GuestIcon testID={state.id} {...state.props} />}
          {state.label ? <Text testID={`${state.id}-label`} class="text-[14px] leading-5">{state.label}</Text> : null}
        </View>
      ))}
    </View>
  );
}
