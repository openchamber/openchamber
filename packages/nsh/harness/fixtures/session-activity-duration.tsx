import { cleanup, host, platform, signal, View } from "nsh";

import { useSessionActivityTimingStore } from "@/sync/session-activity-timing";

import { showLocale } from "../../src/lib/i18n";
import { PauseClock } from "../../src/ui/pause-clock";
import { SessionActivityDuration } from "../../src/ui/session-activity-duration";
import { sessionActivityDurationClass, sessionActivityDurationLocale, sessionActivityDurationStates } from "../../src/ui/session-activity-duration.states";
import { probe } from "../probe";

function LiveDuration() {
  const running = signal(true);
  const startedAt = Date.now() - 7_400;
  const timer = setTimeout(() => running.set(false), 2_500);
  cleanup(() => clearTimeout(timer));
  return (
    <View class="self-start flex-row items-center p-4">
      <SessionActivityDuration
        testID="session-activity-duration-live"
        sessionId="live"
        className={sessionActivityDurationClass}
        running={running()}
        startedAt={startedAt}
        settledMs={12_000}
      />
    </View>
  );
}

function StoredDuration() {
  useSessionActivityTimingStore.setState({ startedAt: new Map([["stored", Date.now() - 7_400]]) });
  return (
    <View class="self-start flex-row items-center p-4">
      <SessionActivityDuration testID="session-activity-duration-stored" sessionId="stored" className={sessionActivityDurationClass} running />
    </View>
  );
}

function DurationRows() {
  const now = Date.now();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <PauseClock paused>
        {sessionActivityDurationStates.map(({ id, width, direction, props, elapsedMs, measuredMs, recordedMs }) => (
          <View testID={`${id}-frame`} class="min-h-[17px] flex-row items-center" style={{ width, direction }}>
            <SessionActivityDuration
              {...props}
              testID={id}
              className={sessionActivityDurationClass}
              startedAt={elapsedMs === undefined ? undefined : now - elapsedMs}
              settledMs={recordedMs ?? measuredMs}
            />
          </View>
        ))}
      </PauseClock>
    </View>
  );
}

export function SessionActivityDurationFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.stored) return <StoredDuration />;
  if (host.params.live) return <LiveDuration />;
  const ready = signal(host.params.english === true || host.params.english === "true");
  if (!ready()) void showLocale(sessionActivityDurationLocale).then((loaded) => ready.set(loaded));
  return () => ready() ? <DurationRows /> : null;
}
