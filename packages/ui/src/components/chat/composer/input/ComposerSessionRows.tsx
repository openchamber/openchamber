import React from 'react';
import { useOpenCodeTrustPaused } from '@/components/projects/useOpenCodeTrustPause';
import { wasFolderMissing } from '@/components/session/sidebar/projects/useProjectFolderMissing';
import { useLastAgentStatus } from '@/hooks/useLastAgentStatus';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { createChatDraftIdentity, getChatDraftIdentityKey, readChatDraft } from '@/lib/chatDraftPersistence';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { createMessageQueueTarget, getMessageQueueKey, useMessageQueueStore } from '@/stores/messageQueueStore';
import { useDraftAttachedFiles } from '@/sync/input-store';
import { useScopedBlockingForms, useScopedBlockingPermissions, useSessionStatus } from '@/sync/sync-context';
import { isBtwOpen, useBtwPanelState } from '../../btw/useBtwPanelState';
import { AutoReviewStrip } from '../../AutoReviewStrip';
import { BackgroundShellsStrip } from '../../BackgroundShellsStrip';
import { ChatColumnSessionContext } from '../../chatColumnSession';
import { ComposerStatusStrip } from '../../ComposerStatusStrip';
import { ExtensionWaitStrip } from '../../ExtensionWaitStrip';
import { BackgroundWorkCounts, BackgroundWorkSheet } from '../../MobileBackgroundWork';
import { PullRequestWatchStrip } from '../../PullRequestWatchStrip';
import { QueuedMessagesStrip } from '../../QueuedMessagesStrip';
import { RevertedMessagesStrip } from '../../RevertedMessagesStrip';
import { SessionDoneHintRow } from '../../SessionDoneHintRow';
import { SessionFolderMissingRow } from '../../SessionFolderMissingRow';
import { SessionGoalRow } from '../../SessionGoalRow';
import { SessionReplyOptions } from '../../SessionReplyOptions';
import { SessionReviewHintRow } from '../../SessionReviewHintRow';
import { SessionTrustPausedRow } from '../../SessionTrustPausedRow';
import { getInlineCommentDraftKey, useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { ComposerContextRows } from '../ui/ComposerContextRows';
import { AttachmentUploadStrip } from './AttachmentUploadStrip';
import { useShownSession } from '../../column/useShownSession';
import { ActivityItem } from '../ui/SessionActivity';

type ComposerSession = { sessionId: string | null; directory: string | null | undefined; draftOpen: boolean };

const useRowsSession = ({ sessionId, directory, draftOpen }: ComposerSession) => {
    const { session, early } = useShownSession();
    const shownId = early ? session.sessionId : sessionId;
    const shownDirectory = (early ? session.directory : directory) ?? undefined;
    const btw = useBtwPanelState(shownId, shownDirectory);
    return { sessionId: shownId, directory: shownDirectory, early, btwOpen: isBtwOpen(btw), draftOpen: !early && draftOpen };
};

export function ComposerBackgroundWork({ onOpen, besideDraft, ...composer }: ComposerSession & {
    onOpen: () => void;
    besideDraft: boolean;
}) {
    const { sessionId, btwOpen, draftOpen } = useRowsSession(composer);
    return btwOpen || draftOpen ? null : <BackgroundWorkCounts sessionId={sessionId} onOpen={onOpen} besideDraft={besideDraft} />;
}

export function ComposerBackgroundWorkSheet({ openings, ...composer }: ComposerSession & { openings: number }) {
    const { sessionId, directory, btwOpen, draftOpen } = useRowsSession(composer);
    return btwOpen || draftOpen || !sessionId ? null : <BackgroundWorkSheet key={sessionId} sessionId={sessionId} directory={directory} openings={openings} />;
}

export function ComposerSessionRows({ foldBackgroundWork, folderMissing, busy, agentStatus, agentSettled, composerRows, composerAgentName, onEditQueued, onSendQueued, ...composer }: ComposerSession & {
    foldBackgroundWork: boolean;
    folderMissing: boolean;
    busy: boolean;
    agentStatus: string | undefined;
    agentSettled: boolean;
    composerRows: React.ReactNode;
    composerAgentName: React.ComponentProps<typeof QueuedMessagesStrip>['composerAgentName'];
    onEditQueued: React.ComponentProps<typeof QueuedMessagesStrip>['onEditMessage'];
    onSendQueued: React.ComponentProps<typeof QueuedMessagesStrip>['onSendMessage'];
}) {
    const { t } = useI18n();
    const { sessionId, directory, early, btwOpen, draftOpen } = useRowsSession(composer);
    const shownAgentStatus = useLastAgentStatus({ sessionId, directory, settled: agentSettled && !early, status: agentStatus });
    const status = useSessionStatus(sessionId ?? '', directory);
    const trustPaused = useOpenCodeTrustPaused(directory);
    const worktreeSetupPending = useWorktreeBootstrapPending(btwOpen ? null : directory ?? null);
    const queueTarget = React.useMemo(() => (sessionId ? createMessageQueueTarget(sessionId, directory, getRuntimeKey()) : null), [directory, sessionId]);
    const sessionContext = React.useMemo(() => ({ sessionId, directory: directory ?? null }), [directory, sessionId]);
    const ofSession = !btwOpen && !draftOpen;
    const showFolderMissing = (early ? wasFolderMissing(directory) : folderMissing) && ofSession && sessionId && directory;
    const isBusy = early ? status !== undefined && status.type !== 'idle' : busy;
    return (
        <div data-composer-persistent-rows="">
            {showFolderMissing ? (
                <ActivityItem kind="folder" icon="alert" label={t('chat.folderMissing.text', { name: directory })} color="var(--status-error)" attention={directory}>
                    <SessionFolderMissingRow sessionId={sessionId} directory={directory} busy={isBusy} />
                </ActivityItem>
            ) : null}
            {trustPaused && directory && !showFolderMissing && !btwOpen ? (
                <ActivityItem kind="trust" icon="alert" label={t('chat.trustPaused.action')} color="var(--status-warning)" attention={directory}>
                    <SessionTrustPausedRow directory={directory} />
                </ActivityItem>
            ) : null}
            {worktreeSetupPending ? <ComposerStatusStrip icon="loader-4" spin text={t('chat.worktreeSetup.running')} /> : null}
            {early ? null : composerRows}
            {btwOpen ? null : <SessionGoalRow sessionId={sessionId} directory={directory} />}
            {ofSession ? (
                <>
                    <ChatColumnSessionContext.Provider value={sessionContext}><AutoReviewStrip /></ChatColumnSessionContext.Provider>
                    <PullRequestWatchStrip key={`pr-watch:${sessionId ?? ''}`} sessionId={sessionId} />
                    {foldBackgroundWork ? null : (
                        <>
                            <ExtensionWaitStrip sessionId={sessionId} />
                            <BackgroundShellsStrip key={sessionId ?? ''} sessionId={sessionId} directory={directory} />
                        </>
                    )}
                    <RevertedMessagesStrip sessionId={sessionId} directory={directory} />
                    <div inert={early}>
                        <QueuedMessagesStrip target={queueTarget} composerAgentName={composerAgentName} onEditMessage={onEditQueued} onSendMessage={onSendQueued} />
                    </div>
                </>
            ) : null}
            {shownAgentStatus ? <ComposerStatusStrip kind="agent" text={shownAgentStatus} /> : null}
        </div>
    );
}

const useRepliesCovered = (sessionId: string | null, directory: string | undefined, early: boolean): boolean => {
    const target = sessionId ? createMessageQueueTarget(sessionId, directory, getRuntimeKey()) : null;
    const queueKey = target ? getMessageQueueKey(target) : null;
    const queued = useMessageQueueStore((state) => queueKey !== null && (state.queuedMessages[queueKey]?.length ?? 0) > 0);
    const asks = useScopedBlockingForms(sessionId, directory).length + useScopedBlockingPermissions(sessionId, directory).length;
    const identity = createChatDraftIdentity(getRuntimeKey(), directory, sessionId);
    const attached = useDraftAttachedFiles(identity).length > 0;
    if (!early) return false;
    return queued || attached || asks > 0 || readChatDraft(identity).text.trim().length > 0;
};

export function ComposerSessionHints({ isMobile, draftKey, videoRow, repliesHidden, onSendReply, onAIReview, ...composer }: ComposerSession & {
    isMobile: boolean;
    draftKey: string | null;
    videoRow: React.ReactNode;
    repliesHidden: boolean;
    onSendReply: (text: string) => Promise<void>;
    onAIReview: () => void;
}) {
    const { sessionId, directory, early, btwOpen, draftOpen } = useRowsSession(composer);
    const covered = useRepliesCovered(sessionId, directory, early);
    const identity = early && !btwOpen ? createChatDraftIdentity(getRuntimeKey(), directory, sessionId) : null;
    const uploadKey = early ? identity && getChatDraftIdentityKey(identity) : draftKey;
    const uploads = <AttachmentUploadStrip draftKey={uploadKey} isMobile={isMobile} />;
    if (btwOpen) return <>{early ? null : videoRow}{uploads}</>;
    return (
        <>
            {draftOpen ? null : <SessionDoneHintRow sessionId={sessionId} directory={directory} />}
            <div inert={early}>
                {draftOpen || isMobile ? null : <SessionReviewHintRow sessionId={sessionId} directory={directory} onAIReview={onAIReview} />}
                <SessionReplyOptions key={sessionId ?? ''} isMobile={isMobile} sessionId={sessionId} directory={directory} hidden={early ? covered : repliesHidden} onSend={onSendReply} />
            </div>
            {early ? null : videoRow}
            {uploads}
        </>
    );
}

export function ComposerSessionContext({ target, className, surfaceActive, ...rows }: {
    target: InlineCommentDraftTarget | null;
    className: string;
} & Pick<React.ComponentProps<typeof ComposerContextRows>, 'isMobile' | 'onOpenAttachment' | 'surfaceActive'>) {
    const { session, early } = useShownSession();
    const btwOpen = isBtwOpen(useBtwPanelState(session.sessionId, session.directory ?? undefined));
    const earlyTarget = React.useMemo(() => (
        early && !btwOpen && session.sessionId && session.directory ? { directory: session.directory, sessionKey: session.sessionId } : null
    ), [btwOpen, early, session]);
    const shownTarget = early ? earlyTarget : target;
    const targetKey = shownTarget ? getInlineCommentDraftKey(getRuntimeKey(), shownTarget.directory, shownTarget.sessionKey) : null;
    const hasDrafts = useInlineCommentDraftStore((state) => targetKey !== null && (state.drafts[targetKey]?.length ?? 0) > 0);
    return hasDrafts
        ? <div className={className} inert={early}><ComposerContextRows {...rows} draftTarget={shownTarget} surfaceActive={surfaceActive && !early} /></div>
        : null;
}
