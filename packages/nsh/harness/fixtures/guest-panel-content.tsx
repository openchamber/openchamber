import { host, platform, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";

import { setLocale } from "../../src/lib/i18n";
import { GuestPanelContent } from "../../src/ui/guest-panel-content";
import { GUEST_MISSING_MODE, GUEST_PANEL_MODE, guestPanelContentStates, guestPanelGuest } from "../../src/ui/guest-panel-content.states";
import { probe } from "../probe";

function fixture(translated: boolean) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (translated) void setLocale("ar");
  useGuestsStore.setState({ guests: [guestPanelGuest], status: "ready", runtimeKey: "fixture" });
  const states = translated ? guestPanelContentStates.filter((state) => state.direction === "rtl") : guestPanelContentStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <GuestPanelContent
            testID={state.id}
            mode={state.guestPresent ? GUEST_PANEL_MODE : GUEST_MISSING_MODE}
            sharedSurface={state.sharedSurface}
            docking={state.docking}
            surfaceMounted={state.surfaceMounted}
            panelOpen={state.panelOpen}
          />
        </View>
      ))}
    </View>
  );
}

export function GuestPanelContentFixture() {
  return fixture(false);
}

export function GuestPanelContentTranslatedFixture() {
  return fixture(true);
}
