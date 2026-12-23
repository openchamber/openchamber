import React from 'react';
import { useOpenCodeTrustPaused } from '@/components/projects/useOpenCodeTrustPause';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { createMessageQueueTarget } from '@/stores/messageQueueStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { AutoReviewStrip } from '../AutoReviewStrip';
import { BackgroundShellsStrip } from '../BackgroundShellsStrip';
import { ComposerStatusStrip } from '../ComposerStatusStrip';
import { ExtensionWaitStrip } from '../ExtensionWaitStrip';
import { PullRequestWatchStrip } from '../PullRequestWatchStrip';
import { QueuedMessagesStrip } from '../QueuedMessagesStrip';
import { SessionGoalRow } from '../SessionGoalRow';
import { SessionTrustPausedRow } from '../SessionTrustPausedRow';
import { ReadOnlySessionMetaRow } from './ReadOnlySessionMetaRow';

export const ReadOnlySessionRows: React.FC<{
    sessionId: string | null;
    directory: string | undefined;
    folderInBanner: boolean;
    archivedSpace?: boolean;
    hideReturnToParent?: boolean;
}> = ({ sessionId, directory: transcriptDirectory, folderInBanner, archivedSpace = false, hideReturnToParent = false }) => {
    const { t } = useI18n();
    const sessionDirectory = useSessionUIStore(
        React.useCallback((state) => (sessionId ? state.getDirectoryForSession(sessionId) : null), [sessionId]),
    );
    const directory = sessionDirectory ?? transcriptDirectory ?? undefined;
    const trustPaused = useOpenCodeTrustPaused(directory) && !folderInBanner;
    const worktreeSetupPending = useWorktreeBootstrapPending(directory ?? null);
    const queueTarget = React.useMemo(
        () => (sessionId ? createMessageQueueTarget(sessionId, directory, getRuntimeKey()) : null),
        [sessionId, directory],
    );
    return (
        <>
            <ReadOnlySessionMetaRow
                sessionId={sessionId}
                directory={transcriptDirectory}
                folderInBanner={folderInBanner}
                archivedSpace={archivedSpace}
                hideReturnToParent={hideReturnToParent}
            />
            {trustPaused && directory ? <SessionTrustPausedRow directory={directory} /> : null}
            {worktreeSetupPending ? <ComposerStatusStrip icon="loader-4" spin text={t('chat.worktreeSetup.running')} /> : null}
            <SessionGoalRow sessionId={sessionId} directory={directory} />
            <AutoReviewStrip />
            <PullRequestWatchStrip key={`pr-watch:${sessionId ?? ''}`} sessionId={sessionId} />
            <ExtensionWaitStrip sessionId={sessionId} />
            <BackgroundShellsStrip key={sessionId ?? ''} sessionId={sessionId} directory={directory} />
            <QueuedMessagesStrip target={queueTarget} composerAgentName={null} />
        </>
    );
};
