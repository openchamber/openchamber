
import React from 'react';

import { useOpenChatLink } from '@/components/chat/useOpenChatLink';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useI18n } from '@/lib/i18n';
import { readDispatchedSessionResult } from '@/lib/opencode/dispatched-session';
import type { Message } from '@/lib/opencode/model';
import type { SessionNotice } from '@/lib/opencode/session-notices';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { cn } from '@/lib/utils';
import { readWorkflowReport } from '@/lib/workflows/report';
import { ReasoningTimelineBlock } from './parts/ReasoningPart';
import { HookResults } from './HookResults';
import { GeneratedVideo } from './SessionVideo';
import { SESSION_NOTICE_ROW_TEXT_CLASS as ROW_TEXT_CLASS, sessionNoticeLine } from './sessionNoticePresentation';
import { NAME_SLOT, readWake, WORKFLOW_REPORT_ICONS } from './wake';

const PlainNoticeLine: React.FC<{ icon: IconName; iconClass?: string; title: string }> = ({ icon, iconClass, title }) => (
    <div className="flex w-full min-w-0 items-center gap-1.5 py-1.5 sm:py-1 ps-px pe-2">
        <span className="flex-shrink-0" style={{ color: 'var(--tools-icon)' }}>
            <Icon name={icon} className={cn('h-3.5 w-3.5', iconClass)} />
        </span>
        <span className={cn(ROW_TEXT_CLASS, 'min-w-0 truncate')} style={{ color: 'var(--tools-description)' }} title={title} dir="auto">
            {title}
        </span>
    </div>
);

export const SessionReportBlock: React.FC<{ report: Message; blockId: string }> = ({ report, blockId }) => {
    const { t } = useI18n();
    const wake = readWake(report, t);
    const dispatched = readDispatchedSessionResult(report);
    const workflow = readWorkflowReport(report);
    if (!wake || (!dispatched && !workflow)) return null;
    const [before, after] = wake.title.split(NAME_SLOT);
    const sessionId = dispatched?.sessionID;
    return (
        <ReasoningTimelineBlock
            text={dispatched?.output ?? workflow?.output ?? ''}
            blockId={blockId}
            actions={sessionId ? (
                <button
                    type="button"
                    className="inline-flex h-6 items-center gap-1.5 whitespace-nowrap typography-meta text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground"
                    onClick={() => void openSessionLink(sessionId, null)}
                >
                    <Icon name="external-link" className="size-3.5 shrink-0" />
                    {t('chat.dispatchedSession.open')}
                </button>
            ) : undefined}
            presentation={{
                icon: workflow ? WORKFLOW_REPORT_ICONS[workflow.state] : wake.icon,
                iconClassName: wake.failed ? 'text-[var(--status-error)]' : undefined,
                title: after === undefined ? wake.title : <>{before}<bdi style={{ color: 'var(--tools-title)' }}>{wake.name}</bdi>{after}</>,
                expandLabel: t(dispatched ? 'chat.dispatchedSession.showAnswer' : 'chat.workflow.report.show'),
                collapseLabel: t(dispatched ? 'chat.dispatchedSession.hideAnswer' : 'chat.workflow.report.hide'),
                markdownVariant: 'assistant',
                maxHeightClassName: 'max-h-[60vh]',
            }}
        />
    );
};

export const SessionNoticeBlock: React.FC<{ notice: SessionNotice; blockId: string }> = ({ notice, blockId }) => {
    const { t } = useI18n();
    const directory = useEffectiveDirectory() ?? '';
    const openChatLink = useOpenChatLink(directory);
    const line = sessionNoticeLine(notice, t, useRepositoryUrlMatcher());
    if (line.mode === 'plain') return <PlainNoticeLine icon={line.icon} iconClass={line.iconClass} title={line.title} />;
    if (line.mode === 'link') {
        return (
            <a
                href={line.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group/notice flex w-full min-w-0 items-center gap-1.5 rounded-xl py-1.5 sm:py-1 ps-px pe-2 text-start focus-visible:outline-none"
                onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                    event.preventDefault();
                    openChatLink(line.url);
                }}
            >
                <span className="flex-shrink-0" style={{ color: 'var(--tools-icon)' }}>
                    <Icon name={line.icon} className={cn('h-3.5 w-3.5', line.iconClass)} />
                </span>
                <span
                    className={cn(ROW_TEXT_CLASS, 'flex-shrink-0 font-normal group-hover/notice:underline group-focus-visible/notice:underline')}
                    style={{ color: 'var(--tools-description)' }}
                >
                    {line.title}
                </span>
                <span className={cn(ROW_TEXT_CLASS, 'min-w-0 truncate')} style={{ color: 'var(--tools-description)' }} title={line.description}>
                    {line.description}
                </span>
            </a>
        );
    }
    return (
        <ReasoningTimelineBlock
            text={line.text}
            blockId={blockId}
            body={line.hook ? <HookResults hook={line.hook} /> : line.video && <GeneratedVideo notice={line.video} directory={directory} />}
            presentation={{
                icon: line.icon,
                iconClassName: line.iconClass,
                title: line.title,
                truncateTitle: line.group === 'page' || line.group === 'hook',
                tone: line.tone,
                expandLabel: line.hook?.expandLabel ?? t('chat.sessionNotice.showDetails'),
                collapseLabel: line.hook?.collapseLabel ?? t('chat.sessionNotice.hideDetails'),
                markdownVariant: 'assistant',
                maxHeightClassName: 'max-h-[60vh]',
            }}
        />
    );
};
