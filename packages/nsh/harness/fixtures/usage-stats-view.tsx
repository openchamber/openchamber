import { signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { UsageStatsContent } from "../../src/ui/usage-stats-view";
import {
  USAGE_STATS_VIEW_ID,
  usageStatsViewRange,
  usageStatsViewScenario,
  usageStatsViewScenarios,
} from "../../src/ui/usage-stats-view.states";
import type { UsageStatsViewScenario } from "../../src/ui/usage-stats-view.states";
import { probe } from "../probe";

export function UsageStatsViewFixture() {
  const scenario = signal<UsageStatsViewScenario>("report");
  const current = () => usageStatsViewScenario(scenario());
  return (
    <View testID="fixture" class="w-[900px] flex-col bg-background text-foreground antialiased">
      <View class="flex-row flex-wrap gap-1 p-2">
        {usageStatsViewScenarios.map((name) => (
          <Button
            testID={`usage-fixture-${name}`}
            variant="outline"
            size="xs"
            label={name}
            onPress={() => {
              probe(`scenario:${name}`)();
              scenario.set(name);
            }}
          />
        ))}
      </View>
      <View testID="usage-view-frame" class="h-[800px] w-[900px]">
        <UsageStatsContent
          testID={USAGE_STATS_VIEW_ID}
          projects={[]}
          range={current().range}
          lastCustom={usageStatsViewRange}
          onChoosePreset={(range) => probe(`preset:${range}`)()}
          onApplyCustom={(range) => probe(`custom:${range.start}:${range.end}`)()}
          entry={current().entry}
          onRefresh={probe("refresh")}
          tools={{ entry: current().tools, load: probe("load-tools") }}
          onRefreshHistory={probe("refresh-history")}
        />
      </View>
    </View>
  );
}
