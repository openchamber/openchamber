import { View } from "nsh";

import { LeadTrackRow } from "../../src/ui/lead-track-row";
import { LEAD_TRACK_NOW, leadTrackRowStates } from "../../src/ui/lead-track-row.states";
import { probe } from "../probe";

export function LeadTrackRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {leadTrackRowStates.map(({ id, width, direction, track, child }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <LeadTrackRow testID={id} track={track} child={child} now={LEAD_TRACK_NOW} onOpen={(opened) => probe(`${id}:open:${opened.session.id}`)()} />
        </View>
      ))}
    </View>
  );
}
