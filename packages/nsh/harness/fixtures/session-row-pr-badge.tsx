import { View } from "nsh";

import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SessionRowPrBadge } from "../../src/ui/session-row-pr-badge";
import { sessionRowPrBadgeStates } from "../../src/ui/session-row-pr-badge.states";
import { probe } from "../probe";

export function SessionRowPrBadgeFixture() {
  bridgeRuntimeAPIs();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionRowPrBadgeStates.map(({ id, width, direction, refLines, moreRefCount, isOneLineTimelineRow }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
          <SessionRowPrBadge
            testID={id}
            primaryRef={refLines[0]}
            refLines={refLines}
            moreRefCount={moreRefCount}
            isOneLineTimelineRow={isOneLineTimelineRow}
            trackerDirectory="/repo"
            openTrackerItem={(url) => probe(`open:${id}:${url}`)()}
          />
        </View>
      ))}
    </View>
  );
}
