import { host, signal, View } from "nsh";

import { WorkStatusMeter, WorkStatusValue } from "../../src/ui/work-status-value-meter";
import {
  workStatusMeterStates,
  workStatusValueMeterLayouts,
  workStatusValueMeterPhases,
  workStatusValueStates,
} from "../../src/ui/work-status-value-meter.states";

export function WorkStatusValueMeterFixture() {
  const layout = workStatusValueMeterLayouts.find(({ id }) => id === host.params["work-status-layout"])
    ?? workStatusValueMeterLayouts[0];
  const phase = signal<(typeof workStatusValueMeterPhases)[number]>(workStatusValueMeterPhases[0]);
  host.on<string>("work-status-value-meter:phase", (id) => {
    const next = workStatusValueMeterPhases.find((entry) => entry.id === id);
    if (next) phase.set(next);
  });

  const valueRow = `flex-row shrink-0 items-center gap-1.5 tabular-nums text-foreground ${
    layout.touch
      ? "h-5 text-[13.5px] leading-5 font-medium"
      : "h-[19.5px] text-[13px] leading-[19.5px]"
  }`;

  return (
    <View
      testID="fixture"
      class="self-start w-64 flex-col gap-3 p-4 bg-background text-foreground antialiased"
      style={{ direction: layout.direction }}
    >
      <View class={valueRow}>
        {workStatusValueStates.map(({ tone, text }) => (
          <WorkStatusValue tone={tone} testID={`work-status-value-${tone}`}>{text}</WorkStatusValue>
        ))}
      </View>
      <View class="flex-col">
        <View class={`${valueRow} justify-end`}>
          <WorkStatusValue tone={phase().tone} testID="work-status-value-context">
            {`${phase().percent.toFixed(1)}%`}
          </WorkStatusValue>
        </View>
        <WorkStatusMeter
          testID="work-status-meter-context"
          percent={phase().percent}
          colorToken={phase().colorToken}
          touch={layout.touch}
        />
      </View>
      {workStatusMeterStates.map(({ id, percent, colorToken }) => (
        <View class="flex-col">
          <WorkStatusMeter testID={`work-status-meter-${id}`} percent={percent} colorToken={colorToken} touch={layout.touch} />
        </View>
      ))}
    </View>
  );
}
