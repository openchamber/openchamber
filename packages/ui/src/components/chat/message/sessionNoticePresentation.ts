import type { IconName } from '@/components/icon/icons';
import type { I18nKey, useI18n } from '@/lib/i18n';
import { isInvisibleText } from '@/lib/invisibleText';
import { fencedBlock, type CodemodeNotice, type PullRequestNotice, type SessionNotice, type VideoNotice } from '@/lib/opencode/session-notices';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { changeRequestTermOfUrl, type RepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { presentHookNotice, type HookNoticeDetails } from './hookNoticePresentation';

export const SESSION_NOTICE_ROW_TEXT_CLASS = 'typography-meta !text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal';
export const SESSION_NOTICE_ERROR_ROW_CLASS = 'border border-[var(--status-error-border)] bg-[var(--status-error-background)]';
export const SESSION_NOTICE_WARNING_ROW_CLASS = 'border border-[var(--status-warning-border)] bg-[var(--status-warning-background)]';
const SESSION_NOTICE_ERROR_ICON_CLASS = 'text-[var(--status-error)]';
const SESSION_NOTICE_WARNING_ICON_CLASS = 'text-[var(--status-warning)]';

const pullRequestEventLabels: Record<PullRequestNotice['events'][number], I18nKey> = {
    merged: 'chat.sessionNotice.pullRequest.merged',
    closed: 'chat.sessionNotice.pullRequest.closed',
    'checks-failed': 'chat.sessionNotice.pullRequest.checksFailed',
    'checks-passed': 'chat.sessionNotice.pullRequest.checksPassed',
    conflict: 'chat.sessionNotice.pullRequest.conflict',
    behind: 'chat.sessionNotice.pullRequest.behind',
    activity: 'chat.sessionNotice.pullRequest.activity',
    'queue-removed': 'chat.sessionNotice.pullRequest.queueRemoved',
    unreadable: 'chat.sessionNotice.pullRequest.unreadable',
};

type Line = { title: string; icon: IconName; iconClass?: string };
export type SessionNoticeLine = Line & (
    { mode: 'plain' }
    | { mode: 'link'; url: string; description: string }
    | { mode: 'folded'; group: 'basic' | 'wait' | 'page' | 'lead' | 'video' | 'hook'; text: string; video?: VideoNotice; hook?: HookNoticeDetails; tone?: 'error' | 'warning' }
);

export function codemodeNoticeSummary(notice: CodemodeNotice, t: ReturnType<typeof useI18n>['t']) {
    if (notice.state === 'error') {
        return { icon: 'error-warning' as const, failed: true, title: t('chat.sessionNotice.codemode.failed') };
    }
    if (notice.state === 'cancelled') {
        return { icon: 'close-circle' as const, failed: false, title: t('chat.sessionNotice.codemode.stopped') };
    }
    if (notice.exitCode !== undefined && notice.exitCode !== 0) {
        return { icon: 'error-warning' as const, failed: true, title: t('chat.sessionNotice.codemode.completedExit', { code: notice.exitCode }) };
    }
    if (notice.signal) {
        return { icon: 'error-warning' as const, failed: true, title: t('chat.sessionNotice.codemode.completedSignal', { signal: notice.signal }) };
    }
    if (notice.shell?.killed) {
        return { icon: 'error-warning' as const, failed: true, title: t('chat.sessionNotice.codemode.completedKilled') };
    }
    return { icon: 'braces' as const, failed: false, title: t('chat.sessionNotice.codemode.completed') };
}

function codemodeNoticeText(notice: CodemodeNotice, t: ReturnType<typeof useI18n>['t']): string {
    const shell = notice.shell;
    if (!shell) return notice.output;
    const sections: string[] = [];
    if (shell.output) sections.push(shell.output);
    if (notice.signal) sections.push(t('chat.sessionNotice.codemode.signal', { signal: notice.signal }));
    if (shell.killed) sections.push(t('chat.sessionNotice.codemode.killed', { reason: shell.killed }));
    if (shell.fullOutputPath) sections.push(t('chat.sessionNotice.codemode.fullOutput', { path: shell.fullOutputPath }));
    if (shell.tail) sections.push(shell.tail);
    return sections.length > 0 ? fencedBlock(sections.join('\n\n'), 'text') : '';
}

export function sessionNoticeLine(notice: SessionNotice, t: ReturnType<typeof useI18n>['t'], repositoryUrls: RepositoryUrlMatcher | undefined): SessionNoticeLine {
    switch (notice.kind) {
        case 'pull-request': {
            const term = repositoryUrls ? changeRequestTermOfUrl(notice.url, repositoryUrls) : 'pullRequest';
            const names = notice.failedChecks.join(', ');
            const authors = notice.authors.join(', ');
            const description = notice.events.map((event) => {
                if (event === 'checks-failed' && names) return t('chat.sessionNotice.pullRequest.checksFailedNames', { names });
                if (event === 'activity' && authors) return t('chat.sessionNotice.pullRequest.activityNames', { names: authors });
                if (event === 'queue-removed' && notice.queueRemovalReason) return t('chat.sessionNotice.pullRequest.queueRemovedWithReason', { reason: notice.queueRemovalReason });
                return t(pullRequestEventLabels[event]);
            }).join(' · ');
            const iconClass = notice.events.includes('checks-failed') ? SESSION_NOTICE_ERROR_ICON_CLASS
                : notice.events.includes('unreadable') ? SESSION_NOTICE_WARNING_ICON_CLASS : undefined;
            return { mode: 'link', icon: 'git-pull-request', iconClass,
                title: t(changeRequestCopy('chat.sessionNotice.pullRequest.title', term), { number: notice.number }), description, url: notice.url };
        }
        case 'extension-wait':
            if (notice.timerMinutes !== undefined && notice.outcome === 'fired') {
                return { mode: 'plain', icon: 'timer', title: t('chat.waits.timerFired', { minutes: notice.timerMinutes }) };
            }
            return { mode: 'folded', group: 'wait', icon: 'timer', iconClass: notice.outcome === 'ended' ? SESSION_NOTICE_WARNING_ICON_CLASS : undefined,
                title: notice.scriptMinutes === undefined ? notice.subject : t('chat.waits.script', { minutes: notice.scriptMinutes }), text: notice.summary };
        case 'page-answer': {
            const title = notice.outcome === 'answered' ? t('chat.sessionNotice.pageAnswer.answered', { title: notice.title, summary: notice.summary })
                : notice.outcome === 'declined' ? t('chat.sessionNotice.pageAnswer.declined', { title: notice.title })
                : t('chat.sessionNotice.pageAnswer.notDrawn', { title: notice.title });
            if (!notice.details) return { mode: 'plain', icon: 'survey', title };
            const failed = notice.outcome === 'ui-not-drawn';
            return { mode: 'folded', group: 'page', icon: failed ? 'error-warning' : 'survey', iconClass: failed ? SESSION_NOTICE_ERROR_ICON_CLASS : undefined, title, text: notice.details };
        }
        case 'lead-handover':
            return { mode: 'plain', icon: 'lead', title: t('chat.sessionNotice.leadHandover', { title: notice.title }) };
        case 'lead-answer': {
            const [single] = notice.answers;
            if (single && notice.answers.length === 1 && notice.suggestions.length === 0) {
                return { mode: 'plain', icon: 'survey', title: t('chat.sessionNotice.leadAnswer', { question: single.question, answer: [single.answer, single.note].filter(Boolean).join(' · ') }) };
            }
            const text = [
                ...notice.answers.map(({ question, answer, note }) => [`- ${question}`, ...(answer ? [`  **${answer}**`] : []), ...(note ? [`  ${note}`] : [])].join('\n')),
                ...notice.suggestions.map(({ item, accepted }) => `- ${item}\n  **${t(accepted ? 'chat.leadDigest.accepted' : 'chat.leadDigest.declined')}**`),
            ].join('\n');
            return { mode: 'folded', group: 'lead', icon: 'survey', title: t('chat.sessionNotice.leadReply'), text };
        }
        case 'video': {
            const title = t(`chat.video.${notice.state}`);
            if (notice.state === 'completed' && notice.path) {
                return { mode: 'folded', group: 'video', icon: 'file-video', title, video: notice,
                    text: notice.path.split(/[\\/]/).pop() || notice.path };
            }
            const icon = notice.state === 'error' ? 'error-warning' : notice.state === 'cancelled' ? 'close-circle' : 'file-video';
            const iconClass = notice.state === 'error' ? SESSION_NOTICE_ERROR_ICON_CLASS : undefined;
            if (!notice.text.trim()) return { mode: 'plain', title, icon, iconClass };
            return { mode: 'folded', group: 'basic', title, icon, iconClass, text: fencedBlock(notice.text, 'text') };
        }
        case 'codemode': {
            const { icon, failed, title } = codemodeNoticeSummary(notice, t);
            const iconClass = failed ? SESSION_NOTICE_ERROR_ICON_CLASS : undefined;
            const text = codemodeNoticeText(notice, t);
            if (!text || isInvisibleText(text)) {
                return { mode: 'plain', icon, iconClass, title };
            }
            return { mode: 'folded', group: 'basic', icon, iconClass, title, text };
        }
        case 'hook': {
            const warning = notice.status === 'error' && notice.warning === true;
            const failed = notice.status !== 'ok';
            return {
                mode: 'folded',
                group: 'hook',
                icon: failed ? 'error-warning' : 'command',
                iconClass: warning ? SESSION_NOTICE_WARNING_ICON_CLASS : failed ? SESSION_NOTICE_ERROR_ICON_CLASS : undefined,
                tone: warning ? 'warning' : failed ? 'error' : undefined,
                ...presentHookNotice(notice, t),
            };
        }
        case 'plugin':
            return { mode: 'folded', group: 'basic', icon: 'information', title: notice.label, text: notice.text };
        case 'restart':
            return { mode: 'folded', group: 'basic', icon: 'information', title: t('chat.sessionNotice.restart'), text: notice.text };
        case 'command-failed':
            return { mode: 'folded', group: 'basic', icon: 'error-warning', iconClass: SESSION_NOTICE_ERROR_ICON_CLASS,
                title: t('chat.sessionNotice.commandFailed', { command: notice.command }), text: notice.text };
        case 'moved': {
            const folder = notice.folder && (notice.folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || notice.folder);
            return { mode: 'folded', group: 'basic', icon: 'information', text: notice.text,
                title: folder ? t('chat.sessionNotice.moved', { folder }) : t('chat.sessionNotice.movedUnknown') };
        }
    }
}
