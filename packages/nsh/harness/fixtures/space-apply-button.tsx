import { cleanup, host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { SpaceApplyButton } from "../../src/ui/space-apply-button";
import {
  spaceApplyButtonLocale,
  spaceApplyButtonOff,
  spaceApplyButtonStates,
  spaceApplyButtonVSCode,
} from "../../src/ui/space-apply-button.states";
import type { SpaceApplyButtonState } from "../../src/ui/space-apply-button.states";
import { probe } from "../probe";

function Fixture(states: readonly SpaceApplyButtonState[], enabled: boolean) {
  const previous = useUIStore.getState().isolatedSpacesEnabled;
  useUIStore.setState({ isolatedSpacesEnabled: enabled });
  cleanup(() => useUIStore.setState({ isolatedSpacesEnabled: previous }));

  const appliedSpace = signal<string | null>(null);
  const ready = signal(false);
  void showLocale(spaceApplyButtonLocale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? states.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="relative min-h-7 flex-row items-start" style={{ width, direction }}>
          <SpaceApplyButton
            {...props}
            testID={id}
            openApplyDialog={(spaceId) => {
              probe(`apply:${id}:${spaceId}`)();
              appliedSpace.set(spaceId);
            }}
          />
          {props.spaceId && appliedSpace() === props.spaceId
            ? <View testID={`${id}-requested`} class="pointer-events-none absolute start-0 top-0 size-px" />
            : null}
        </View>
      )) : null}
    </View>
  );
}

export function SpaceApplyButtonFixture() {
  return Fixture(spaceApplyButtonStates, true);
}

export function SpaceApplyButtonOffFixture() {
  return Fixture([spaceApplyButtonOff], false);
}

export function SpaceApplyButtonVSCodeFixture() {
  return Fixture([spaceApplyButtonVSCode], true);
}
