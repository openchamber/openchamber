import { View } from "nsh";

import { TrackerSettings } from "../../src/ui/tracker-settings";
import type { TrackerAuthAccess } from "../../src/ui/tracker-settings";
import { quietTrackerAPI } from "../../src/ui/tracker-settings.fixture-api";
import { trackerSettingsStates } from "../../src/ui/tracker-settings.states";
import type { TrackerSettingsState } from "../../src/ui/tracker-settings.states";
import { probe } from "../probe";

const authOf = (state: TrackerSettingsState): TrackerAuthAccess => ({
  entry: { status: state.status, isLoading: state.status === null, hasChecked: state.status !== null },
  current: () => state.status,
  refreshStatus: async () => state.status,
  setStatus: probe(`${state.id}-set-status`),
});

export function TrackerSettingsFixture() {
  const trackers = quietTrackerAPI((name) => probe(name)());
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {trackerSettingsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <TrackerSettings testID={state.id} descriptor={state.descriptor} extension={state.extension} trackers={trackers} trackerAuth={authOf(state)} />
        </View>
      ))}
    </View>
  );
}
