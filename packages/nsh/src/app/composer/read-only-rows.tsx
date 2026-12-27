import { cleanup } from "nsh";

import { useWorktreeBootstrapPending } from "@/hooks/useWorktreeBootstrapPending";
import { createMessageQueueTarget, getMessageQueueKey, useMessageQueueStore } from "@/stores/messageQueueStore";
import { useUIStore } from "@/stores/useUIStore";
import { hasActiveSubagent, useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { ComposerStatusStrip } from "../../ui/composer-status-strip";
import { QueuedMessagesStrip } from "../../ui/queued-messages-strip";
import { SessionGoalRow } from "../../ui/session-goal-row";
import { setSessionGoalStatus } from "../goals/goal-actions";
import { observeGoalObjective } from "../goals/goal-objective";
import { observeSessionGoal } from "../goals/goal-state";
import { BackgroundWorkRow, TrustPausedRow, trustPaused } from "./session-rows";
import { SessionWaitStrips } from "./session-wait-strips";

type ReadOnlySessionRowsProps = { sessionId: string; directory: string | null; folderInBanner: boolean; busy: boolean };

export function ReadOnlySessionRows(props: ReadOnlySessionRowsProps) {
  const own = select(useSessionUIStore, (state) => state.getDirectoryForSession(props.sessionId));
  const directory = () => own() ?? props.directory;
  const pausedFolder = trustPaused(directory);
  const settingUp = useHook(() => useWorktreeBootstrapPending(directory()));
  const goalEnabled = select(useUIStore, (state) => state.sessionGoalEnabled);
  const sessionId = () => props.sessionId;
  const goal = observeSessionGoal(sessionId, directory, goalEnabled, () => props.busy);
  const shownGoal = () => (goalEnabled() ? goal() : null);
  const objective = observeGoalObjective(sessionId, shownGoal);
  const waitingForSubagents = select(useGlobalSessionStatusStore, (state) => hasActiveSubagent(props.sessionId, state.activeSessionIds));

  const target = memo(() => createMessageQueueTarget(props.sessionId, directory(), getRuntimeKey()));
  const queues = select(useMessageQueueStore, (state) => state.queuedMessages);
  const queued = () => {
    const place = target();
    return place ? queues()[getMessageQueueKey(place)] : undefined;
  };
  const queue = useMessageQueueStore.getState();
  const shown = new AbortController();
  cleanup(() => shown.abort());

  return (
    <>
      {pausedFolder() && !props.folderInBanner ? <TrustPausedRow directory={pausedFolder() ?? ""} /> : null}
      {settingUp() ? <ComposerStatusStrip testID="read-only-worktree-setup" icon="loader-4" spin text={t("chat.worktreeSetup.running")} /> : null}
      {shownGoal() ? (
        <SessionGoalRow
          testID="read-only-goal"
          sessionId={props.sessionId}
          directory={directory() ?? undefined}
          goal={shownGoal()}
          objectiveContent={objective()}
          sessionStatus={props.busy ? { type: "busy" } : { type: "idle" }}
          waitingForSubagents={waitingForSubagents()}
          setSessionGoalStatus={setSessionGoalStatus}
        />
      ) : null}
      <SessionWaitStrips sessionId={props.sessionId} directory={directory() ?? undefined} />
      <BackgroundWorkRow sessionId={props.sessionId} directory={directory() ?? undefined} />
      <QueuedMessagesStrip
        testID="read-only-queue"
        target={target()}
        queuedMessages={queued()}
        composerAgentName={null}
        removeFromQueue={queue.removeFromQueue}
        reorderQueue={queue.reorderQueue}
        capturePendingQueueItem={(place, messageId) => queue.capturePendingQueueItem(place, messageId, shown.signal)}
      />
    </>
  );
}
