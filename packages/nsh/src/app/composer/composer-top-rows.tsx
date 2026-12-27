import { cleanup, View } from "nsh";
import type { JSX } from "nsh";

import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { hasActiveSubagent, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { ComposerPersistentRowsHeight } from "../../chat/composer-presentation";
import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { ComposerStatusStrip } from "../../ui/composer-status-strip";
import { KeepFieldFocus } from "../../ui/keep-field-focus";
import { SessionGoalRow } from "../../ui/session-goal-row";
import { setSessionGoalStatus } from "../goals/goal-actions";
import { creatingRowShown, isSessionBeingCreated } from "./first-sends";
import {
  BackgroundWorkRow, DraftNotesRow, SessionHintRows, TrustPausedRow, trustPaused, WorktreeSetupRow, worktreeSetupPending,
  type SessionHintRowsProps,
} from "./session-rows";
import { SessionWaitStrips } from "./session-wait-strips";

export function ComposerDraftRows(props: { targetDirectory: string; setupDirectory: string; workDraftId?: string | null; starting: boolean; unavailableMachine?: string | null }) {
  const pausedFolder = trustPaused(() => props.targetDirectory || null);
  const setupPending = worktreeSetupPending(() => props.setupDirectory || null);
  const creatingShown = creatingRowShown(() => props.starting && !setupPending());
  return (
    <KeepFieldFocus>
      {pausedFolder() ? <TrustPausedRow directory={pausedFolder() ?? ""} /> : null}
      {setupPending() ? <WorktreeSetupRow /> : null}
      {creatingShown() ? <ComposerStatusStrip testID="composer-creating-session" icon="loader-4" spin text={t("chat.draft.creatingSession")} /> : null}
      <DraftNotesRow draftId={props.workDraftId ?? null} />
      {props.unavailableMachine != null ? (
        <ComposerStatusStrip testID="composer-machine-unavailable" icon="alert" text={t("chat.chatInput.machines.unavailable", { machine: props.unavailableMachine })} />
      ) : null}
    </KeepFieldFocus>
  );
}

type ComposerSessionRowsProps = Omit<SessionHintRowsProps, "sessionId"> & {
  sessionId: string | null;
  targetDirectory: string;
  busy: boolean;
  folderMissing: boolean;
  folderRow: JSX.Element;
  goal: SessionGoalPayload | null;
  objectiveContent: string | null;
  revertRow: JSX.Element;
  queueRow: JSX.Element;
  agentStatus?: string;
};

export function ComposerSessionRows(props: ComposerSessionRowsProps) {
  const pausedFolder = trustPaused(() => props.targetDirectory || null);
  const shownSession = () => (props.sessionId ? [props.sessionId] : []);
  const setupPending = worktreeSetupPending(() => props.targetDirectory || null);
  const creatingShown = creatingRowShown(() => props.sessionId !== null && isSessionBeingCreated(props.sessionId) && !setupPending());
  const waitingForSubagents = select(useGlobalSessionStatusStore, (state) => hasActiveSubagent(props.sessionId ?? "", state.activeSessionIds));
  const onPersistentHeight = ComposerPersistentRowsHeight();
  cleanup(() => onPersistentHeight(0));
  return (
    <KeepFieldFocus>
      <View onLayout={({ bounds }) => onPersistentHeight(bounds.size.height)}>
        {props.folderRow}
        {pausedFolder() && !props.folderMissing ? <TrustPausedRow directory={pausedFolder() ?? ""} /> : null}
        {setupPending() ? <WorktreeSetupRow /> : null}
        {creatingShown() ? <ComposerStatusStrip testID="composer-creating-session" icon="loader-4" spin text={t("chat.draft.creatingSession")} /> : null}
        {props.goal ? (
          <SessionGoalRow
            testID="composer-goal"
            sessionId={props.sessionId}
            directory={props.directory}
            goal={props.goal}
            objectiveContent={props.objectiveContent}
            sessionStatus={props.busy ? { type: "busy" } : { type: "idle" }}
            waitingForSubagents={waitingForSubagents()}
            setSessionGoalStatus={setSessionGoalStatus}
          />
        ) : null}
        {props.sessionId ? <SessionWaitStrips sessionId={props.sessionId} directory={props.directory} /> : null}
        <Each of={shownSession()}>{(id) => <BackgroundWorkRow sessionId={id()} directory={props.directory} />}</Each>
        {props.revertRow}
        {props.queueRow}
        {props.agentStatus ? <ComposerStatusStrip testID="composer-agent-status" text={props.agentStatus} /> : null}
      </View>
      <Each of={shownSession()}>
        {(id) => (
          <SessionHintRows
            sessionId={id()}
            directory={props.directory}
            working={props.working}
            mobile={props.mobile}
            suggestionHidden={props.suggestionHidden}
            onApplySuggestion={props.onApplySuggestion}
            onReview={props.onReview}
          />
        )}
      </Each>
    </KeepFieldFocus>
  );
}
