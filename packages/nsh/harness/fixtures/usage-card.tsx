import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { UsageCard } from "../../src/ui/usage-card";
import type { UsageCardFormat } from "../../src/ui/usage-card";
import { usageCardStates } from "../../src/ui/usage-card.states";
import { probe } from "../probe";

const format: UsageCardFormat = {
  valueLabel: (window) => window.valueLabel ?? "",
  resetLabel: (_resetAt, fallback) => fallback ?? "",
  resetDuration: () => null,
  windowLabel: (title) => (title === "5h" ? t("quota.window.5h") : t("quota.window.weekly")),
};

export function UsageCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {usageCardStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, direction: state.direction }}>
          <UsageCard
            testID={state.id}
            title={state.title}
            window={state.window}
            subtitle={state.subtitle}
            showToggle={state.showToggle}
            toggleEnabled={state.toggleEnabled}
            onToggle={probe(`${state.id}-toggle`)}
            format={format}
          />
        </View>
      ))}
    </View>
  );
}
