import { signal, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SessionActivityIndicator } from "../../src/ui/session-activity-indicator";
import { indicatorFixture as fixture, sessionActivityIndicatorStates } from "../../src/ui/session-activity-indicator.states";
import { probe } from "../probe";

const controlsClass = "items-center justify-center bg-muted text-foreground text-[13px] leading-5 antialiased";
const controlStyle = { width: fixture.controlWidth, height: fixture.controlHeight };

export function SessionActivityIndicatorFixture() {
  const animated = signal<boolean | undefined>(undefined);
  const toggle = () => {
    probe("toggle-animation")();
    animated.set(!animated());
  };
  const translate = () => {
    probe("change-language")();
    void showLocale("ar");
  };

  return (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground"
      style={{ gap: fixture.gap, paddingVertical: fixture.paddingBlock, paddingStart: fixture.paddingInline, paddingEnd: fixture.paddingInline }}
    >
      {sessionActivityIndicatorStates.map(({ id, width, direction, props }) => (
        <View
          testID={`${id}-frame`}
          class="flex-row items-center"
          style={{ width, direction }}
          focusable={false}
          onPress={"tooltip" in props ? probe(`press:${id}`) : undefined}
        >
          <SessionActivityIndicator testID={id} {...props} animatedActivityIndicators={animated()} />
        </View>
      ))}
      <View
        testID={fixture.animation}
        role="button"
        accessibilityLabel={t(fixture.animationKey)}
        accessibilityState={{ pressed: animated() === true }}
        onPress={toggle}
        class={controlsClass}
        style={controlStyle}
      >
        <Text>{t(fixture.animationKey)}</Text>
      </View>
      <View
        testID={locale() === "ar" ? fixture.translated : fixture.language}
        role="button"
        accessibilityLabel={t(fixture.languageKey)}
        onPress={translate}
        class={controlsClass}
        style={controlStyle}
      >
        <Text>{t(fixture.languageKey)}</Text>
      </View>
    </View>
  );
}
