import { useLayoutEffect, useState } from "react";

import { SessionActivityDuration } from "@/components/session/SessionActivityDuration";
import { PauseClock } from "@/components/ui/pause-clock";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionActivityTimingStore } from "@/sync/session-activity-timing";

import { sessionActivityDurationClass, sessionActivityDurationLocale, sessionActivityDurationStates } from "../../../src/ui/session-activity-duration.states";
import { Tag } from "./tag";

export function SessionActivityDurationFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const activity = useSessionActivityTimingStore.getState();
    const global = useGlobalSessionsStore.getState();
    const locale = useI18nStore.getState();
    const now = Date.now();
    const startedAt = new Map(activity.startedAt);
    const settledMs = new Map(activity.settledMs);
    const entityById = new Map(global.entityById);
    for (const { props: { sessionId }, elapsedMs, measuredMs, recordedMs } of sessionActivityDurationStates) {
      if (elapsedMs !== undefined) startedAt.set(sessionId, now - elapsedMs);
      if (measuredMs !== undefined) settledMs.set(sessionId, measuredMs);
      if (recordedMs !== undefined) {
        const record: Session = {
          id: sessionId, directory: "/repo", projectID: "project", title: sessionId, cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: 1, updated: now, idle: now },
          metadata: { openchamber: { turn: { endedAt: now, durationMs: recordedMs } } },
        };
        entityById.set(sessionId, record);
      }
    }
    useSessionActivityTimingStore.setState({ startedAt, settledMs });
    useGlobalSessionsStore.setState({ entityById });
    useI18nStore.setState({ locale: sessionActivityDurationLocale, dictionary: dict });
    setReady(true);
    return () => {
      useSessionActivityTimingStore.setState(activity);
      useGlobalSessionsStore.setState({ entityById: global.entityById });
      useI18nStore.setState({ locale: locale.locale, dictionary: locale.dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <PauseClock paused>
        <div className="flex flex-col items-start gap-3 p-4">
          {sessionActivityDurationStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex min-h-[17px] items-center" style={{ width }}>
              <Tag id={id}>
                <SessionActivityDuration {...props} className={sessionActivityDurationClass} />
              </Tag>
            </div>
          ))}
        </div>
      </PauseClock>
    </I18nProvider>
  );
}
