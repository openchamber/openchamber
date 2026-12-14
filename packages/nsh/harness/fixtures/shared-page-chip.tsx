import { View } from "nsh";

import { SharedPageChip } from "../../src/ui/shared-page-chip";
import { sharedPageChipStates } from "../../src/ui/shared-page-chip.states";
import { probe } from "../probe";

export function SharedPageChipFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sharedPageChipStates.map((state) => (
        <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
          <SharedPageChip
            testID={state.id}
            reference={state.reference}
            onChange={(next) => probe(`${state.id}:change:${next.title ?? ""}`)()}
            received={{
              page: state.page,
              turnedOff: state.turnedOff ?? false,
              checked: state.checked ?? false,
              registerError: state.registerError ?? null,
              relayError: state.relayError ?? null,
              text: state.page?.opened ? { agentText: `Page: ${state.page.title ?? ""}`, outline: state.outline ?? [] } : null,
            }}
            onRetry={async () => probe(`${state.id}:retry`)()}
          />
        </View>
      ))}
    </View>
  );
}
