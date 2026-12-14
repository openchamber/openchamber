import { host, platform, View } from "nsh";

import { ThemeBackdrop } from "../../src/ui/theme-backdrop";
import { themeBackdropFrameHeight, themeBackdropPictureSize, themeBackdropStates } from "../../src/ui/theme-backdrop.states";
import pictureUrl from "../../units/theme-backdrop/fixture-background.svg?url";
import { probe } from "../probe";

export function ThemeBackdropFixture() {
  const pointer = host.params.case === "theme-backdrop-pointer";
  const states = pointer ? themeBackdropStates.filter(({ id }) => id === "theme-backdrop-cover") : themeBackdropStates;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="w-full gap-3 bg-background">
      {states.map(({ id, width, direction, background }) => (
        <View class="w-full items-end" style={{ direction }}>
          <View testID={`${id}-frame`} class="relative" style={{ width, height: themeBackdropFrameHeight }}>
            {pointer ? <View testID="theme-backdrop-covered-control" class="absolute inset-0" role="button" accessibilityLabel="Workspace control" onPress={probe("theme-backdrop-covered-press")} /> : null}
            <ThemeBackdrop
              testID={id}
              background={background && {
                ...background,
                image: background.picture ? { url: pictureUrl, size: themeBackdropPictureSize } : undefined,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
