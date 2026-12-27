import { cleanup, signal, type Accessor } from "nsh";
import { z } from "zod";

import { useForegroundShellStoppingIds } from "@/components/chat/message/parts/foregroundShellStop";
import { useResumeOpenCodeFolder } from "@/components/projects/useOpenCodeTrustPause";
import { useWorktreeBootstrapPending } from "@/hooks/useWorktreeBootstrapPending";
import { opencodeClient } from "@/lib/opencode/client";
import type { Metadata, Session, SessionStatus } from "@/lib/opencode/model";
import { isOpenCodeTrustPaused, subscribeOpenCodeTrust } from "@/lib/opencodeTrust";
import { getCurrentSessionAssist } from "@/lib/sessionAssistMetadata";
import { leaveFinishedSessions } from "@/lib/sessionTabs";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDraftsStore, type SessionDraftAttachmentNote } from "@/stores/useSessionDraftsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { backgroundImagesOfSessions, useBackgroundImagesStore } from "@/sync/background-images";
import { backgroundShellsOfSessions, sessionsInTree, useBackgroundShellsStore } from "@/sync/background-shells";
import { settleRunningOperatorChildren } from "@/sync/operator-children-done";
import { patchSessionMetadata, setSessionWorkState } from "@/sync/session-actions";
import { useSession, useSessionStatus } from "@/sync/sync-context";

import { stagedReverts } from "../../chat/staged-reverts";
import { t } from "../../lib/i18n";
import { sessions as listed } from "../../sources/desktop-data";
import { followRunningShells } from "../../state/background-work-bridge";
import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { shallow } from "../../state/zustand-shallow";
import { BackgroundShellsStrip } from "../../ui/background-shells-strip";
import { ComposerStatusStrip } from "../../ui/composer-status-strip";
import { DraftAttachmentNotes } from "../../ui/draft-attachment-notes";
import { SessionDoneHintRow } from "../../ui/session-done-hint-row";
import { SessionReviewHintRow } from "../../ui/session-review-hint-row";
import { SessionSuggestionChip } from "../../ui/session-suggestion-chip";
import { SessionTrustPausedRow } from "../../ui/session-trust-paused-row";

type SessionRowProps = { sessionId: string; directory?: string };

export function BackgroundWorkRow(props: SessionRowProps) {
  followRunningShells(() => props.directory ?? null);
  const parentOf = (id: string) => track(useGlobalSessionsStore).entityById.get(id)?.parentID
    ?? listed().items.find((row) => row.id === id)?.parentId
    ?? undefined;
  const tree = (working: ReadonlySet<string>) => new Set(sessionsInTree(working, props.sessionId, parentOf));
  const shells = memo(() => {
    const { byId, sessionIds } = track(useBackgroundShellsStore);
    return backgroundShellsOfSessions(byId, tree(sessionIds));
  }, shallow);
  const images = memo(() => {
    const { byId, sessionIds } = track(useBackgroundImagesStore);
    return backgroundImagesOfSessions(byId, tree(sessionIds));
  }, shallow);
  const stopping = useHook(useForegroundShellStoppingIds);
  return (
    <BackgroundShellsStrip
      testID="composer-background-work"
      sessionId={props.sessionId}
      directory={props.directory}
      shells={shells()}
      images={images()}
      foregroundStoppingIds={stopping()}
      stopBackgroundShells={(request) => opencodeClient.stopBackgroundShells(request)}
    />
  );
}

export function trustPaused(directory: Accessor<string | null>): Accessor<string | null> {
  const changes = signal(0);
  cleanup(subscribeOpenCodeTrust(() => changes.update((count) => count + 1)));
  return memo(() => {
    void changes();
    const path = directory();
    return isOpenCodeTrustPaused(path) ? path : null;
  });
}

export function TrustPausedRow(props: { directory: string }) {
  const resume = useHook(useResumeOpenCodeFolder);
  return <SessionTrustPausedRow testID="composer-trust-paused" directory={props.directory} resumeFolder={(directory) => resume()(directory)} />;
}

export const worktreeSetupPending = (directory: Accessor<string | null>): Accessor<boolean> =>
  useHook(() => useWorktreeBootstrapPending(directory()));

export function WorktreeSetupRow() {
  return <ComposerStatusStrip testID="composer-worktree-setup" icon="loader-4" spin text={t("chat.worktreeSetup.running")} />;
}

const NO_NOTES: readonly SessionDraftAttachmentNote[] = [];

export function DraftNotesRow(props: { draftId: string | null }) {
  const notes = select(useSessionDraftsStore, (state) => (props.draftId && state.runtimeKey === getRuntimeKey()
    ? state.drafts.find((draft) => draft.id === props.draftId)?.attachmentNotes ?? NO_NOTES
    : NO_NOTES));
  return <DraftAttachmentNotes testID="composer-draft-notes" notes={notes()} />;
}

const metadataSchema = z.record(z.string(), z.json());
const namespaceOf = (value: Metadata[string] | undefined): Metadata => metadataSchema.safeParse(value).data ?? {};

const withoutSuggestion = (metadata: Metadata): Metadata => {
  const namespace = namespaceOf(metadata.openchamber);
  const assist = { ...namespaceOf(namespace.assist) };
  delete assist.suggestion;
  return { ...metadata, openchamber: { ...namespace, assist } };
};

const dismissSuggestion = async (sessionId: string): Promise<void> => {
  await patchSessionMetadata(sessionId, undefined, withoutSuggestion);
};

export type SessionHintRowsProps = SessionRowProps & {
  working: boolean;
  mobile: boolean;
  suggestionHidden: boolean;
  onApplySuggestion: (text: string) => void;
  onReview: (sessionId: string, directory: string) => void;
};

export function SessionHintRows(props: SessionHintRowsProps) {
  const record = select(useGlobalSessionsStore, (state) => state.entityById.get(props.sessionId));
  const live = useHook(() => ({
    session: useSession(props.sessionId, props.directory),
    status: useSessionStatus(props.sessionId, props.directory),
  }));
  const session = memo((): Session | undefined => {
    const held = record();
    if (!held) return undefined;
    const idle = Math.max(held.time.idle ?? 0, live().session?.time.idle ?? 0);
    const messageID = stagedReverts().get(props.sessionId);
    return { ...held, time: { ...held.time, idle }, revert: messageID ? { messageID } : held.revert };
  }, (left, right) => left === right || (left !== undefined && right !== undefined && left.metadata === right.metadata
    && left.time.idle === right.time.idle && left.revert?.messageID === right.revert?.messageID && left.id === right.id));
  const status = (): SessionStatus | undefined => (props.working ? { type: "busy" } : live().status);
  const idle = () => (status()?.type ?? "idle") === "idle";
  const offers = select(useUIStore, (state) => state.sessionSuggestionEnabled);
  const suggestion = memo(() => (offers() && idle() ? getCurrentSessionAssist(session())?.suggestion || null : null));
  return (
    <>
      <SessionDoneHintRow
        testID="composer-done-hint"
        sessionId={props.sessionId}
        directory={props.directory}
        session={session()}
        status={status()}
        settleRunningOperatorChildren={settleRunningOperatorChildren}
        setSessionWorkState={setSessionWorkState}
        leaveFinishedSessions={leaveFinishedSessions}
      />
      {props.mobile ? null : (
        <SessionReviewHintRow
          testID="composer-review-hint"
          sessionId={props.sessionId}
          directory={props.directory}
          session={session()}
          status={status()}
          requestWalkthroughTarget={(directory, target) => useWalkthroughStore.getState().requestTarget(directory, target)}
          onAIReview={() => { if (props.directory) props.onReview(props.sessionId, props.directory); }}
        />
      )}
      <SessionSuggestionChip
        testID="composer-suggestion"
        sessionId={props.sessionId}
        directory={props.directory}
        hidden={props.suggestionHidden}
        suggestion={suggestion()}
        onApply={props.onApplySuggestion}
        onDismissSuggestion={dismissSuggestion}
      />
    </>
  );
}
