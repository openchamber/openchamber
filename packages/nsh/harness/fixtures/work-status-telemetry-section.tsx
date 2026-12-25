import { signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusTelemetrySection } from "../../src/ui/work-status-telemetry-section";
import { showLocale } from "../../src/lib/i18n";
import {
  TELEMETRY_DIRECTORY,
  TELEMETRY_DURATIONS,
  TELEMETRY_LIVE_ID,
  TELEMETRY_LIVE_SESSION,
  TELEMETRY_RATES,
  TELEMETRY_TOKENS,
  telemetryLiveStats,
  telemetryTransitions,
  workStatusTelemetrySectionStates,
} from "../../src/ui/work-status-telemetry-section.states";
import type { TelemetryTransition } from "../../src/ui/work-status-telemetry-section.states";
import { probe } from "../probe";

const formatFrom = (table: ReadonlyMap<number, string>) => (value: number) => table.get(value) ?? String(value);

export function WorkStatusTelemetrySectionFixture() {
  return <StaticFixture translated={false} />;
}

export function WorkStatusTelemetrySectionRtlFixture() {
  return <StaticFixture translated />;
}

function StaticFixture({ translated }: { translated: boolean }) {
  useUIStore.setState({ workStatusExpandedSections: { telemetry: true } });
  if (translated) void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusTelemetrySectionStates.map(({ id, width, direction, sessionId, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WorkStatusPresence.Provider value={(section, present) => probe(`${id}:presence:${section}:${present}`)()}><WorkStatusTelemetrySection
            testID={id}
            sessionId={sessionId}
            directory={TELEMETRY_DIRECTORY}
            stats={props.stats}
            idle={props.idle}
            formatTelemetryDuration={formatFrom(TELEMETRY_DURATIONS)}
            formatTelemetryTokens={formatFrom(TELEMETRY_TOKENS)}
            formatThroughputRate={formatFrom(TELEMETRY_RATES)}
          /></WorkStatusPresence.Provider>
        </View>
      ))}
    </View>
  );
}

export function WorkStatusTelemetrySectionLiveFixture() {
  useUIStore.setState({ workStatusExpandedSections: {} });
  const transition = signal<TelemetryTransition>("waiting");
  const stats = () => {
    switch (transition()) {
      case "ready":
      case "busy":
      case "retry":
        return telemetryLiveStats;
      case "corrected":
        return { ...telemetryLiveStats, responseTokensPerSecond: 20 };
      default: return null;
    }
  };
  return (
    <View testID="fixture" class="items-start gap-3 p-4">
      <View testID={`${TELEMETRY_LIVE_ID}-frame`} class="w-[320px]">
        <WorkStatusTelemetrySection
          testID={TELEMETRY_LIVE_ID}
          sessionId={transition() === "other-session" ? "other-session" : TELEMETRY_LIVE_SESSION}
          directory={transition() === "other-directory" ? "/other" : TELEMETRY_DIRECTORY}
          stats={stats()}
          idle={transition() === "ready" || transition() === "corrected"}
          formatTelemetryDuration={formatFrom(TELEMETRY_DURATIONS)}
          formatTelemetryTokens={formatFrom(TELEMETRY_TOKENS)}
          formatThroughputRate={formatFrom(TELEMETRY_RATES)}
        />
      </View>
      {telemetryTransitions.map((next) => (
        <View role="button" testID={`telemetry-${next}`} onPress={() => transition.set(next)}><Text>{next}</Text></View>
      ))}
    </View>
  );
}
