import { host, View } from "nsh";

import { OpenChamberPage } from "../../src/ui/open-chamber-page";
import { openChamberPageState, settingsAvailability } from "../../src/ui/open-chamber-page.states";
import { SettingsAvailabilityProvider } from "../../src/ui/settings-section";

export function OpenChamberPageFixture() {
  const state = openChamberPageState(String(host.params.state ?? ""));
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View class="h-[640px]" style={{ width: state.width }}>
        <SettingsAvailabilityProvider value={settingsAvailability(state)}>
          <OpenChamberPage testID={state.id} section={state.section} surface={state.surface} />
        </SettingsAvailabilityProvider>
      </View>
    </View>
  );
}
