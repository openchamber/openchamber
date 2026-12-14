import { host, View } from "nsh";
import type { OverviewData } from "@/components/overview/useOverviewData";
import type { Session } from "@/lib/opencode/model";

import { t } from "../../src/lib/i18n";
import { OverviewPage } from "../../src/ui/overview-view";
import { OVERVIEW_QUESTION, overviewSessions, overviewVariantOf, overviewViewStates, overviewWaitingPage } from "../../src/ui/overview-view.states";
import { probe } from "../probe";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const compactDate = (time: number) => {
  const diff = Math.max(0, Date.now() - time);
  if (diff < HOUR) return t("common.relative.minutesAgoCompact", { count: Math.max(1, Math.floor(diff / 60_000)) });
  if (diff < DAY) return t("common.relative.hoursAgoCompact", { count: Math.floor(diff / HOUR) });
  return t("common.relative.daysAgoCompact", { count: Math.floor(diff / DAY) });
};

const data: OverviewData = {
  ready: true,
  failed: false,
  sections: {
    waiting: [
      { section: "waiting", session: overviewSessions.asking, reason: "question", pr: null },
      { section: "waiting", session: overviewSessions.finished, reason: "finished", pr: null },
    ],
    running: [],
    done: [
      { section: "done", session: overviewSessions.doneA, signal: "hint" },
      { section: "done", session: overviewSessions.doneB, signal: "hint" },
    ],
    working: [],
    stalled: [],
  },
  leftOut: [],
  cleanup: [],
  worktreeOf: () => null,
  gitOf: () => null,
  sessionsIn: () => [],
  isWorktreeInUse: () => false,
  projectOf: () => ({ label: "repo", color: null }),
  machineOf: () => null,
  refreshGit: () => undefined,
};

const EMPTY_SECTIONS: OverviewData["sections"] = { waiting: [], running: [], done: [], working: [], stalled: [] };

export function OverviewPageFixture() {
  const variant = overviewVariantOf(String(host.params.variant ?? ""));
  const shownData: OverviewData =
    variant === "loading" || variant === "loading-pages"
      ? { ...data, ready: false, sections: EMPTY_SECTIONS }
      : variant === "calm"
        ? { ...data, sections: EMPTY_SECTIONS }
        : data;
  const pages = variant === "loading" || variant === "calm" ? [] : [overviewWaitingPage];
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {overviewViewStates.map(({ id, layout, width, height, direction }) => (
        <View testID={`${id}-frame`} class="relative overflow-hidden" style={{ width, height, direction }}>
          <OverviewPage
            testID={id}
            layout={layout}
            onLeave={probe(`leave:${id}`)}
            data={shownData}
            waitingPages={pages}
            openReceivedPage={(receivedId) => probe(`page:${id}:${receivedId}`)()}
            askedOf={(session: Session) => (session.id === overviewSessions.asking.id ? OVERVIEW_QUESTION : null)}
            markSessionsDone={(sessions) => {
              probe(`done:${id}:${sessions.map((session) => session.id).join(",")}`)();
              return Promise.resolve([]);
            }}
            formatSessionCompactDateLabel={compactDate}
          />
        </View>
      ))}
    </View>
  );
}
