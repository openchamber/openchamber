import { computed, effect, signal, Text } from "nsh";

import { formatSessionActivityDuration } from "@/components/session/sessionActivityDurationFormat";
import { getRecordedTurnDurationMs } from "@/lib/sessionTurnMetadata";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionActivityTimingStore } from "@/sync/session-activity-timing";

import { select } from "../state/bind";
import { t, translate } from "../lib/i18n";
import { cx } from "./class-names";
import { ClockPaused, clockStep } from "./clock";
import { TooltipContent } from "./tooltip";

export type SessionActivityDurationProps = {
  sessionId: string;
  running: boolean;
  className?: string;
  startedAt?: number;
  settledMs?: number;
  testID?: string;
};

export function SessionActivityDuration(props: SessionActivityDurationProps) {
  const timedStart = select(useSessionActivityTimingStore, (state) => state.startedAt.get(props.sessionId));
  const measured = select(useSessionActivityTimingStore, (state) => state.settledMs.get(props.sessionId));
  const startedAt = () => props.startedAt ?? timedStart();
  const active = () => props.running && startedAt() !== undefined;
  const paused = ClockPaused();
  const second = clockStep(active, "second");
  const now = signal(Date.now());
  effect(() => {
    if (!active() || paused) return;
    second();
    now.set(Date.now());
  });

  // React's row also reads the turn duration the host recorded in the session metadata
  // (getRecordedTurnDurationMs), which is the only source once a turn has settled.
  const recorded = select(useGlobalSessionsStore, (state) => getRecordedTurnDurationMs(state.entityById.get(props.sessionId)));
  const durationMs = computed(() => {
    if (!props.running) return props.settledMs ?? recorded() ?? measured();
    const start = startedAt();
    return start === undefined ? undefined : Math.max(0, now() - start);
  });
  const visible = computed(() => durationMs() !== undefined);
  const label = computed(() => {
    const duration = durationMs();
    return duration === undefined ? undefined : formatSessionActivityDuration(duration, translate);
  });
  const description = () => t(
    props.running ? "sessions.sidebar.session.status.activeFor" : "sessions.sidebar.session.status.lastTurnDuration",
    { duration: label() },
  );
  return () => visible() ? (
    <Text
      testID={props.testID}
      class={cx("shrink-0 tabular-nums", props.running ? "text-status-info" : "text-status-success", props.className)}
      role="text"
      accessibilityLabel={description()}
      tooltip={<TooltipContent><Text>{description()}</Text></TooltipContent>}
    >
      {label()}
    </Text>
  ) : null;
}
