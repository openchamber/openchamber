import { View } from "nsh";

import { DateTimeFormat, NumberFormat } from "../../src/lib/i18n/intl";
import { UsageHistorySection } from "../../src/ui/usage-history-section";
import type { HistoryFormats } from "../../src/ui/usage-history-section";
import {
  usageHistoryFixture,
  usageHistoryProjectLabels,
  usageHistorySectionStates,
} from "../../src/ui/usage-history-section.states";

const formats: HistoryFormats = {
  integer: new NumberFormat("en-US"),
  compact: new NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
  cost: new NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }),
  costCompact: new NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }),
  day: new DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
};

export function UsageHistorySectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {usageHistorySectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <UsageHistorySection
            testID={state.id}
            range={state.range}
            project={state.project}
            projectLabels={usageHistoryProjectLabels}
            formats={formats}
            entry={{ history: usageHistoryFixture, syncing: false, error: null }}
          />
        </View>
      ))}
    </View>
  );
}
