import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { RunHereButton, ScheduledTaskRunnerLine } from "../../src/ui/scheduled-task-runner";
import { scheduledTaskRunnerLocale, scheduledTaskRunnerStates } from "../../src/ui/scheduled-task-runner.states";
import { probe } from "../probe";

function RunnerCase({ state }: { state: (typeof scheduledTaskRunnerStates)[number] }) {
  const { id, width, direction, props } = state;
  const pressed = signal(false);
  const recordPress = probe(`${id}-button`);

  return (
    <View testID={id} style={{ width, direction }}>
      <ScheduledTaskRunnerLine testID={`${id}-line`} {...props} />
      <View class="items-start">
        <RunHereButton
          testID={`${id}-button`}
          {...props}
          onRunHere={() => {
            recordPress();
            pressed.set(true);
          }}
        />
      </View>
      {pressed() ? <View testID={`${id}-ran`} class="size-2 bg-foreground" /> : null}
    </View>
  );
}

export function ScheduledTaskRunnerLineFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(scheduledTaskRunnerLocale);
  return () => locale() === scheduledTaskRunnerLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {scheduledTaskRunnerStates.map((state) => <RunnerCase state={state} />)}
    </View>
  ) : null;
}
