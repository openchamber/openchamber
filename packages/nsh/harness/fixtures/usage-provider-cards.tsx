import { View } from "nsh";

import { UsageProviderCards } from "../../src/ui/usage-provider-cards";
import { usageProviderCardsStates } from "../../src/ui/usage-provider-cards.states";

export function UsageProviderCardsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {usageProviderCardsStates.map(({ id, width, direction, displayMode, groups }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <UsageProviderCards
            testID={id}
            groups={groups}
            displayMode={displayMode}
            timeFormatPreference="auto"
            resetDisplay="absolute"
            formatQuotaWindowValueLabel={(window) => window.valueLabel ?? ""}
            formatQuotaResetLabel={(_resetAt, fallback) => fallback ?? ""}
          />
        </View>
      ))}
    </View>
  );
}
