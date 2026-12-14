import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileInstancesSurface } from "../../src/ui/mobile-instances-surface";
import {
  mobileInstancesSurfaceHeight,
  mobileInstancesSurfaceLocale,
  mobileInstancesSurfaceStates,
} from "../../src/ui/mobile-instances-surface.states";
import { probe } from "../probe";

export function MobileInstancesSurfaceFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = host.params.state;
  const states = state ? mobileInstancesSurfaceStates.filter(({ id }) => id === state) : mobileInstancesSurfaceStates;
  void showLocale(mobileInstancesSurfaceLocale);

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === mobileInstancesSurfaceLocale && states.map(({ id, width, direction }) => (
        <View testID={id} style={{ width, height: mobileInstancesSurfaceHeight, direction }}>
          <MobileInstancesSurface
            onConnect={probe(`${id}:onConnect`)}
            onActiveConnectionDeleted={probe(`${id}:onActiveConnectionDeleted`)}
          />
        </View>
      ))}
    </View>
  );
}
