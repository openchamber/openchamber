
import React from 'react';

import { useOpenChatLink } from '@/components/chat/useOpenChatLink';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useI18n } from '@/lib/i18n';
import type { SessionNotice } from '@/lib/opencode/session-notices';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { cn } from '@/lib/utils';
import { ReasoningTimelineBlock } from './parts/ReasoningPart';
import { SESSION_NOTICE_ROW_TEXT_CLASS as ROW_TEXT_CLASS, sessionNoticeLine } from './sessionNoticePresentation';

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

export const SessionNoticeBlock: React.FC<{ notice: SessionNotice; blockId: string }> = ({ notice, blockId }) => {
    const { t } = useI18n();
    const openChatLink = useOpenChatLink(useEffectiveDirectory() ?? '');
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
            presentation={{
                icon: line.icon,
                iconClassName: line.iconClass,
                title: line.title,
                expandLabel: t('chat.sessionNotice.showDetails'),
                collapseLabel: t('chat.sessionNotice.hideDetails'),
                markdownVariant: 'assistant',
                maxHeightClassName: 'max-h-[60vh]',
            }}
        />
    );
};
