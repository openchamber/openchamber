import React from 'react';
import { useI18n } from '@/lib/i18n';
import type { UncommittedChangesCheck } from '@/lib/worktrees/worktreeStatus';

export const WorktreeRemovalWarnings: React.FC<{
    check: UncommittedChangesCheck['outcome'] | 'checking';
    unpushedSubmodules: string[];
}> = ({ check, unpushedSubmodules }) => {
    const { t } = useI18n();
    if (check === 'checking') return null;
    return (
        <>
            {check === 'dirty' && (
                <p className="typography-meta text-[var(--status-warning-text)]">{t('sessions.sidebar.sessionDialogs.worktree.uncommittedWarning')}</p>
            )}
            {check === 'failed' && (
                <p className="typography-meta text-[var(--status-warning-text)]">{t('sessions.sidebar.sessionDialogs.worktree.uncommittedCheckFailedWarning')}</p>
            )}
            {unpushedSubmodules.length > 0 && (
                <p className="typography-meta text-[var(--status-warning-text)]">{t('sessions.sidebar.sessionDialogs.worktree.unpushedSubmodulesWarning', { paths: unpushedSubmodules.join(', ') })}</p>
            )}
        </>
    );
};
