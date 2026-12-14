import { createAnimatedValue, effect, reduceMotion, signal, Text, View } from "nsh";

import { t } from "../lib/i18n";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";

export type AppStartupOverlayProps = {
  ready: boolean;
  animated?: boolean;
  testID?: string;
};

const SLOW_START_HINT_DELAY_MS = 10_000;

export function AppStartupOverlay(props: AppStartupOverlayProps) {
  const dismissed = signal(false);
  const slow = signal(false);
  const opacity = createAnimatedValue(1);

  effect(() => {
    if (dismissed()) return;
    if (!props.ready) {
      opacity.set(1);
      slow.set(false);
      const timer = setTimeout(() => slow.set(true), SLOW_START_HINT_DELAY_MS);
      return () => clearTimeout(timer);
    }
    if (reduceMotion()) {
      dismissed.set(true);
      return;
    }
    let active = true;
    void opacity.timing(0, { duration: 300, easing: [0, 0, 0.58, 1] }).then(({ finished }) => {
      if (active && finished && props.ready) dismissed.set(true);
    });
    return () => {
      active = false;
      void opacity.stop();
    };
  });

  return (
    <If when={!dismissed()}>
      <View
        testID={props.testID}
        class="absolute inset-0 items-center justify-center bg-surface-background text-foreground"
        style={{ opacity, zIndex: 9999, pointerEvents: props.ready ? "none" : "auto" }}
      >
        <View testID={props.testID ? `${props.testID}-logo` : undefined}>
          <OpenChamberLogo
            width={120}
            height={120}
            isAnimated={props.animated}
            variant="splash"
            label={t("openChamberLogo.aria.logo")}
          />
        </View>
        <If when={slow()}>
          <Text
            testID={props.testID ? `${props.testID}-slow` : undefined}
            role="text"
            accessibilityLabel={t("startup.overlay.slow")}
            accessibilityLiveRegion="polite"
            class="absolute inset-x-0 px-6 text-center text-[16px] leading-[24px] text-muted-foreground"
            style={{ top: "50%", marginTop: 84 }}
          >
            {t("startup.overlay.slow")}
          </Text>
        </If>
      </View>
    </If>
  );
}
