import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { PauseClock } from "../../src/ui/pause-clock";
import { Toaster } from "../../src/ui/sonner";
import { WorkStatusWarmingToggle } from "../../src/ui/work-status-warming-toggle";
import { warmingFixtureGeometry as geometry, workStatusWarmingToggleStates } from "../../src/ui/work-status-warming-toggle.states";
import { probe } from "../probe";

export function WorkStatusWarmingToggleFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("de");
  const live = host.params.liveClock === "true";
  return () => locale() === "de" ? (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground antialiased"
      style={{ gap: geometry.gap, paddingVertical: geometry.paddingBlock, paddingHorizontal: geometry.paddingInline }}
    >
      <PauseClock paused={!live}>
        {workStatusWarmingToggleStates.map(({ id, width, direction, props, warmFor, reject }) => {
          const duration = live && warmFor ? 1800 : warmFor;
          const deadline = () => duration === undefined ? props.warmUntil : Date.now() + duration;
          const warmUntil = signal(deadline());
          return (
            <View
              testID={`${id}-frame`}
              class="flex-row items-center"
              style={{ width, direction, height: geometry.rowHeight }}
              onPress={probe(`${id}:parent`)}
              focusable={false}
              onMouseEnter={duration === undefined ? undefined : () => warmUntil.set(deadline())}
            >
              <WorkStatusWarmingToggle
                {...props}
                enabled={host.params.disabled === "true" ? false : props.enabled}
                testID={id}
                warmUntil={warmUntil()}
                setSessionWarm={async (sessionId, directory, warm) => {
                  probe(`${id}:${sessionId}:${directory}:${warm}`)();
                  if (reject) throw new Error("Warming request failed");
                  warmUntil.set(warm ? null : undefined);
                }}
              />
            </View>
          );
        })}
      </PauseClock>
      <Toaster closeLabel={t("dialog.common.actions.close")} />
    </View>
  ) : null;
}
