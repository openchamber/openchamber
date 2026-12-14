import React from 'react';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/icon/Icon';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { formatSubagentAgent, subagentTaskLabel } from '@/lib/sessionDisplayTitle';
import { useOpenSubtask } from './useOpenSubtask';

export const OpenSubtaskButton: React.FC<{
    sessionId: string;
    agent: string | undefined;
    task: string | undefined;
    isMobile: boolean;
}> = ({ sessionId, agent, task, isMobile }) => {
    const { t, locale } = useI18n();
    const openSubtask = useOpenSubtask();
    const fallback = t('chat.workStatus.subagent.untitled');
    const resolvedAgent = formatSubagentAgent(agent, { locale, t });
    const label = t('chat.toolPart.openSubtask', { type: resolvedAgent ?? fallback });

    const handleOpen = (event: React.MouseEvent) => {
        event.stopPropagation();
        openSubtask(sessionId, subagentTaskLabel(resolvedAgent, task) || fallback, isMobile);
    };

    return (
        <HoverTooltip label={label}>
            <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={handleOpen}
                className={cn(
                    'oc-row-icon-button flex-shrink-0 inline-flex h-4 w-4 items-center justify-center rounded transition-opacity',
                    'opacity-60 hover:opacity-100 focus-visible:opacity-100',
                )}
                style={{ color: 'var(--tools-icon)' }}
                aria-label={label}
            >
                <Icon name="external-link" className="h-3 w-3" />
            </button>
        </HoverTooltip>
    );
};
