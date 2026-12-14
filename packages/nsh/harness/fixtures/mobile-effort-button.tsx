import { host, platform, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { showLocale } from "../../src/lib/i18n";
import { MobileEffortButton } from "../../src/ui/mobile-effort-button";
import {
  getMobileEffortButtonState,
  mobileEffortButtonStandaloneStates,
  mobileEffortButtonStoreState,
} from "../../src/ui/mobile-effort-button.states";
import { probe } from "../probe";

export function MobileEffortButtonFixture() {
  const state = getMobileEffortButtonState(String(host.params.unit ?? ""));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useConfigStore.setState(mobileEffortButtonStoreState(state.store));
  if (state.locale !== "en") void showLocale(state.locale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {state.frames.map(({ id, width, direction, className }) => {
        const cycle = probe(`${id}:onCycleThinking`);
        return (
          <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }} onFocusIn={probe(`${id}:focus`)}>
            <MobileEffortButton
              testID={id}
              className={className}
              onCycleThinking={() => {
                cycle();
                useConfigStore.getState().cycleCurrentVariant();
              }}
              onOpenThinking={probe(`${id}:onOpenThinking`)}
            />
          </View>
        );
      })}
    </View>
  );
}

export const mobileEffortButtonFixtureEntries = mobileEffortButtonStandaloneStates.map(
  ({ frames }) => [frames[0].id, MobileEffortButtonFixture] as const,
);
