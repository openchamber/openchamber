import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { useChatTranscriptDirectory } from '@/components/chat/chatColumnSession';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { TOOL_ICON_ACTION_CLASS } from './toolRowStyles';
import { subtaskAgentLabel, useOpenSubtask } from './useOpenSubtask';

export const OpenSubtaskButton: React.FC<{
    sessionId: string;
    agent: string | undefined;
    isMobile: boolean;
}> = ({ sessionId, agent, isMobile }) => {
    const { t } = useI18n();
    const openSubtask = useOpenSubtask();
    const directory = useChatTranscriptDirectory();
    const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory));
    const agentLabel = subtaskAgentLabel(agents, agent, t);
    const label = t('chat.toolPart.openSubtask', { type: agentLabel });

    const handleOpen = (event: React.MouseEvent) => {
        event.stopPropagation();
        openSubtask(sessionId, agentLabel, isMobile);
    };

    return (
        <HoverTooltip label={label}>
            <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={handleOpen}
                className={TOOL_ICON_ACTION_CLASS}
                aria-label={label}
            >
                <Icon name="external-link" className="h-3 w-3" />
            </button>
        </HoverTooltip>
    );
};
