import { Image, View } from "nsh";

import { useButtonIcon } from "./button-icon-slot";
import { spinnerPhase } from "./clock";
import bar from "./spinner-bar.svg";
import { SPINNER_BARS } from "./spinner.states";

const TAIL_OPACITY = [1, 0.82, 0.66, 0.52, 0.4, 0.32, 0.26, 0.22];

export type SpinnerProps = {
  class?: string;
  accessibilityLabel?: string;
  testID?: string;
  barTestIDs?: boolean;
};

export function Spinner(props: SpinnerProps) {
  useButtonIcon();
  const lit = spinnerPhase(() => true, SPINNER_BARS);
  return (
    <View
      testID={props.testID}
      role={props.accessibilityLabel ? "image" : undefined}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityElementsHidden={props.accessibilityLabel ? undefined : true}
      class={`relative size-4 shrink-0 ${props.class ?? ""}`}
    >
      {TAIL_OPACITY.map((_, index) => (
        <Image
          testID={props.testID && props.barTestIDs ? `${props.testID}-bar-${index}` : undefined}
          src={bar}
          class="absolute inset-0 tint-current"
          style={{
            transform: [{ rotate: `${index * (360 / SPINNER_BARS)}deg` }],
            opacity: TAIL_OPACITY[(lit() - index + SPINNER_BARS) % SPINNER_BARS],
          }}
        />
      ))}
    </View>
  );
}
