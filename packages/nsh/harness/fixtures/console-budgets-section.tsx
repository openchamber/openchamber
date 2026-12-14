import { host, View } from "nsh";

import { ConsoleBudgetsSection } from "../../src/ui/console-budgets-section";
import { consoleBudgetsSectionStates } from "../../src/ui/console-budgets-section.states";
import { currentIntlLocale } from "../../src/lib/i18n";
import { DateTimeFormat } from "../../src/lib/i18n/intl";

const resetLabel = (resetsAt: number) =>
  new DateTimeFormat(currentIntlLocale(), { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(resetsAt);

export function ConsoleBudgetsSectionFixture() {
  const remaining = host.params.display === "remaining";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {consoleBudgetsSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ConsoleBudgetsSection
            testID={state.id}
            consoleBudgets={state.consoleBudgets}
            quotaDisplay={{ displayMode: remaining ? "remaining" : "usage", resetDisplay: "absolute" }}
            formatResetLabel={resetLabel}
          />
        </View>
      ))}
    </View>
  );
}
