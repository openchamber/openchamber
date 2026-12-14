import { host, platform, signal, View } from "nsh";

import { SessionSuggestionChip } from "../../src/ui/session-suggestion-chip";
import { sessionSuggestionChipStates } from "../../src/ui/session-suggestion-chip.states";
import type { SessionSuggestionChipState } from "../../src/ui/session-suggestion-chip.states";
import { probe } from "../probe";

function SuggestionFrame({ state }: { state: SessionSuggestionChipState }) {
  const { id, width, direction } = state;
  const hidden = signal(state.hidden ?? false);
  const suggestion = signal(state.suggestion);
  let shouldReject = state.rejectDismissal;
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SessionSuggestionChip
        testID={id}
        sessionId={state.hasSession === false ? null : id}
        hidden={hidden()}
        suggestion={suggestion()}
        onApply={(text) => {
          probe(`${id}:apply:${text}`)();
          hidden.set(true);
        }}
        onDismissSuggestion={async (sessionId) => {
          probe(`${sessionId}:dismiss`)();
          if (shouldReject) {
            shouldReject = false;
            await new Promise<void>((resolve) => setTimeout(resolve, 1000));
            throw new Error("Fixture metadata write failed");
          }
          suggestion.set(null);
        }}
      />
    </View>
  );
}

export function SessionSuggestionChipFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-12 text-foreground antialiased">
      {sessionSuggestionChipStates.map((state) => (
        <SuggestionFrame state={state} />
      ))}
    </View>
  );
}
