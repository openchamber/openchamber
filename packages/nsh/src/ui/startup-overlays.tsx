import { createAnimatedValue, effect, reduceMotion, signal, Text, View } from "nsh";

import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { SLOW_START_HINT_DELAY_MS, startupStrings } from "./startup-overlays.states";

export type AppStartupOverlayProps = {
  ready: boolean;
  animated?: boolean;
  slowText?: string;
  testID?: string;
};

export function AppStartupOverlay(props: AppStartupOverlayProps) {
  const dismissed = signal(false);
  const slow = signal(false);
  const opacity = createAnimatedValue(1);
  effect(() => {
    if (props.ready) return;
    slow.set(false);
    opacity.set(1);
    dismissed.set(false);
    const timer = setTimeout(() => slow.set(true), SLOW_START_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (!props.ready) return;
    if (reduceMotion()) {
      dismissed.set(true);
      return;
    }
    void opacity.timing(0, { duration: 300, easing: "easeOut" }).then(({ finished }) => {
      if (finished && props.ready) dismissed.set(true);
    });
  });
  return (
    <>
      {dismissed() ? null : (
        <View
          testID={props.testID}
          class={`${props.ready ? "pointer-events-none" : ""} absolute inset-0 z-50 items-center justify-center bg-surface-background text-foreground`}
          style={{ opacity }}
        >
          <OpenChamberLogo
            testID={props.testID ? `${props.testID}-logo` : undefined}
            width={120}
            height={120}
            isAnimated={props.animated}
            variant="splash"
            label={startupStrings.logo}
          />
          {slow() ? (
            <Text
              testID={props.testID ? `${props.testID}-slow` : undefined}
              accessibilityLiveRegion="polite"
              class="absolute inset-x-0 px-6 text-center text-muted-foreground"
              style={{ top: "50%", marginTop: 84 }}
            >
              {props.slowText ?? startupStrings.slow}
            </Text>
          ) : null}
        </View>
      )}
    </>
  );
}

export type ConfigUpdateOverlayProps = { updating: boolean; testID?: string };

export function ConfigUpdateOverlay(props: ConfigUpdateOverlayProps) {
  return (
    <>
      {props.updating ? (
        <View testID={props.testID} class="absolute inset-0 z-50 items-center justify-center bg-background/90">
          <OpenChamberLogo
            testID={props.testID ? `${props.testID}-logo` : undefined}
            width={80}
            height={80}
            isAnimated
            label={startupStrings.logo}
          />
        </View>
      ) : null}
    </>
  );
}
