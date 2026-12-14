import { effect, host, platform, signal, Text, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { clockStep } from "../../src/ui/clock";
import { PauseClock } from "../../src/ui/pause-clock";
import { SubagentActivityText, SubagentContextValue } from "../../src/ui/subagent-live";
import { activitySample, activityStates, contextStates, fixtureLocale } from "../../src/ui/subagent-live.states";
import { probe } from "../probe";

export function SubagentActivityTextFixture() {
  const live = signal(host.params.live === "true");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(fixtureLocale);
  return () => locale() === fixtureLocale ? (
    <View testID="fixture" class="self-start items-start gap-1 bg-background p-4">
      <Button testID="subagent-live-enable-clock" variant="outline" size="sm" label="Start live clock" onPress={() => live.set(true)} />
      {live() ? <Rows live /> : <Rows live={false} />}
    </View>
  ) : null;
}

function ClockMarks({ start }: { start: number }) {
  const step = clockStep(() => true, "second");
  const elapsed = signal(0);
  effect(() => { step(); elapsed.set(Date.now() - start); });
  return (
    <>
      {elapsed() >= 950 ? <View testID="subagent-live-first-second" class="size-1" /> : null}
      {elapsed() >= 1_950 ? <View testID="subagent-live-second-second" class="size-1" /> : null}
    </>
  );
}

function Rows({ live }: { live: boolean }) {
  const now = Date.now();
  return (
    <PauseClock paused={!live}>
      <View class="items-start gap-1">
        {activityStates.map((state) => {
          const { id, width, direction } = state;
          const { props, activity } = activitySample(state, now, live);
          const quiet = state.quiet == null ? state.quiet : <Text>{state.quiet}</Text>;
          return (
            <View testID={`${id}-frame`} style={{ width, direction: direction ?? "ltr" }}>
              <View testID={id} class="text-[12px] leading-4 text-muted-foreground">
                <SubagentActivityText {...props} activity={activity} quiet={quiet} />
              </View>
            </View>
          );
        })}
        {contextStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
            <SubagentContextValue testID={id} {...props} />
          </View>
        ))}
        {live ? <ClockMarks start={now} /> : null}
      </View>
    </PauseClock>
  );
}
