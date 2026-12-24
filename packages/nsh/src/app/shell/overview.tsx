import { useOpenReceivedPage } from "@/components/chat/sharePages/received/openReceivedPage";
import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { markOverviewSessionsDone, removeOverviewWorktree } from "@/components/overview/overviewActions";
import type { OverviewWorktreeTarget } from "@/components/overview/overviewActions";
import { useOverviewData, useOverviewReviewRequests } from "@/components/overview/useOverviewData";
import { formatSessionCompactDateLabel } from "@/components/session/sidebar/utils";
import { useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import type { Session } from "@/lib/opencode/model";
import { isNothingLost } from "@/lib/overview/overviewModel";
import { revealPanelQuestion } from "@/lib/workflows/panel";
import { openQuestionOf, openTriggeredRun, useTriggeredRunsAskingYou } from "@/lib/workflows/triggered";
import { getWorktreeDisplayName } from "@/lib/worktrees/worktreeManager";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { settleRunningOperatorChildren } from "@/sync/operator-children-done";

import { useHook } from "../../state/hooks/use-hook";
import { OverviewPage, OverviewView } from "../../ui/overview-view";

async function markSessionsDone(sessions: readonly Session[]): Promise<readonly Session[]> {
  if (!await settleRunningOperatorChildren(sessions.map((session) => session.id))) return [];
  return markOverviewSessionsDone(sessions);
}

export type OverviewHostProps = {
  mobile?: { onLeave: () => void };
};

export function OverviewHost(props: OverviewHostProps = {}) {
  const sources = useHook(() => {
    const waitingPages = useReceivedPagesStore((state) => state.waitingForAnswer);
    const askingRuns = useTriggeredRunsAskingYou();
    const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);
    return {
      data: useOverviewData(),
      reviews: useOverviewReviewRequests(),
      openReceivedPage: useOpenReceivedPage(),
      openTrackerItem: useOpenTrackerItem(),
      waitingPages: waitingPages.map((page) => ({ receivedId: page.receivedId, title: page.title ?? "", senderLabel: page.sender.label, createdAt: page.createdAt })),
      askingRuns: askingRuns.map((run) => ({ id: run.id, name: run.name, question: openQuestionOf(run)?.question ?? null, open: () => openTriggeredRun(run) })),
      askedOf: (session: Session): string | null => {
        const requests = blockingBySession.get(session.id);
        return requests?.forms[0]?.title || requests?.pages[0]?.title || null;
      },
    };
  });
  const shared = () => ({
      data: sources().data,
      reviews: sources().reviews,
      waitingPages: sources().waitingPages,
      askingRuns: sources().askingRuns,
      openReceivedPage: (receivedId: string, title: string) => sources().openReceivedPage(receivedId, title),
      askedOf: (session: Session) => sources().askedOf(session),
      openTrackerItem: (url: string, directory: string | null) => void sources().openTrackerItem(url, directory),
      revealPanelQuestion,
      markSessionsDone,
      removeWorktree: removeOverviewWorktree,
      isNothingLost,
      worktreeDisplayName: (target: OverviewWorktreeTarget) => getWorktreeDisplayName(target.worktree),
      formatSessionCompactDateLabel,
  });
  const mobile = props.mobile;
  if (mobile) return <OverviewPage {...shared()} layout="mobile" onLeave={mobile.onLeave} />;
  return (
    <OverviewView
      data={sources().data}
      reviews={sources().reviews}
      waitingPages={sources().waitingPages}
      askingRuns={sources().askingRuns}
      openReceivedPage={(receivedId, title) => sources().openReceivedPage(receivedId, title)}
      askedOf={(session) => sources().askedOf(session)}
      openTrackerItem={(url, directory) => void sources().openTrackerItem(url, directory)}
      revealPanelQuestion={revealPanelQuestion}
      markSessionsDone={markSessionsDone}
      removeWorktree={removeOverviewWorktree}
      isNothingLost={isNothingLost}
      worktreeDisplayName={(target) => getWorktreeDisplayName(target.worktree)}
      formatSessionCompactDateLabel={formatSessionCompactDateLabel}
    />
  );
}
