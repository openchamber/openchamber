import { useUIStore } from "@/stores/useUIStore";
import { cleanup, host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileAppSettings } from "../../src/ui/mobile-app-settings";
import { mobileAppSettingsStates } from "../../src/ui/mobile-app-settings.states";
import { probe } from "../probe";

export const mobileAppSettingsFixtures = mobileAppSettingsStates.map((state) => {
  function MobileAppSettingsFixture() {
    const previous = useUIStore.getState();
    useUIStore.setState({
      mobileKeepScreenAwake: state.value,
      setMobileKeepScreenAwake: (value) => {
        probe(`keep-screen-awake:${value}`)();
        previous.setMobileKeepScreenAwake(value);
      },
    });
    cleanup(() => useUIStore.setState({
      mobileKeepScreenAwake: previous.mobileKeepScreenAwake,
      setMobileKeepScreenAwake: previous.setMobileKeepScreenAwake,
    }));

    if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
    if (state.locale !== locale()) void showLocale(state.locale);

    return (
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
        {state.frames.map(({ id, width }) => (
          <View testID={`${id}-frame`} style={{ width, direction: state.direction }}>
            {() => locale() === state.locale && <MobileAppSettings testID={id} {...state.props} />}
          </View>
        ))}
      </View>
    );
  }
  return [state.id, MobileAppSettingsFixture] as const;
});
