import { View } from "nsh";

import { LeadDigestRow } from "../../src/ui/lead-digest-row";
import { LEAD_DIGEST_DIRECTORY, leadDigestNow, leadDigestRowStates, leadDigestSession } from "../../src/ui/lead-digest-row.states";
import { probe } from "../probe";

export function LeadDigestRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {leadDigestRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <LeadDigestRow
            testID={state.id}
            sessionId={`ses-${state.id}`}
            directory={LEAD_DIGEST_DIRECTORY}
            session={leadDigestSession(state)}
            now={leadDigestNow}
            sendLeadReply={(sessionId) => {
              probe(`send:${sessionId}`)();
              return Promise.resolve();
            }}
          />
        </View>
      ))}
    </View>
  );
}
