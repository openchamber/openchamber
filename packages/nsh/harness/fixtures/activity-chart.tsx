import { host, signal, View } from "nsh";
import { bucketWindowKey } from "@/components/views/usage/usageStatsModel";
import type { UsageStats } from "@/lib/opencode/session-stats";

import { NumberFormat, DateTimeFormat } from "../../src/lib/i18n/intl";
import { ActivityChart } from "../../src/ui/activity-chart";
import type { ActivityFormats, ActivityTokenState } from "../../src/ui/activity-chart";
import { Button } from "../../src/ui/button";
import { activityChartStates } from "../../src/ui/activity-chart.states";
import { setAnnouncer } from "../../src/ui/live-announcement";
import { probe } from "../probe";

const formats: ActivityFormats = {
  integer: new NumberFormat("en-US"),
  compact: new NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }),
  day: new DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
};

const tokens = (total: number) => ({ input: total / 2, output: total / 4, reasoning: 0, cacheRead: total / 4, cacheWrite: 0, total });

function tokenState(buckets: { from: number; to: number }[], enabled: boolean): ActivityTokenState {
  const mode = host.params.tokens ?? "loading";
  const entries = new Map(
    buckets.map((bucket, index) => {
      const failed = mode === "failed" && index % 4 === 1;
      const loaded = mode !== "loading" && !failed;
      return [bucketWindowKey(bucket.from, bucket.to), { tokens: loaded ? tokens(1000 * (index + 1)) : null, loading: !loaded && !failed, error: failed ? "offline" : null }];
    }),
  );
  const failed = [...entries.values()].filter((entry) => entry.error).length;
  const loaded = [...entries.values()].filter((entry) => entry.tokens).length;
  return { entries, loaded, failed, total: buckets.length, loading: enabled && mode === "loading", error: failed ? "offline" : null, retry: probe("retry") };
}

export function ActivityChartFixture() {
  const revision = signal(0);
  const trace = host.params.trace === "renders";
  const statsOf = (stats: UsageStats) => {
    revision();
    return stats;
  };
  setAnnouncer((message) => probe(`announce:${message}`)());
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {activityChartStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ActivityChart
            testID={state.id}
            stats={statsOf(state.stats)}
            timeZone="UTC"
            formats={formats}
            projectDirectory={null}
            activityTokens={(buckets, _directory, _zone, enabled) => {
              if (trace) probe(`render:${state.id}`)();
              return tokenState(buckets, enabled);
            }}
          />
        </View>
      ))}
      {trace ? <Button testID="rerender" label="rerender" onPress={() => revision.update((value) => value + 1)} /> : null}
    </View>
  );
}
