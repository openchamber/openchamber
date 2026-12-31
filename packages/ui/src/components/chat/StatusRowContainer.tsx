import React from 'react';

import { useActivityRowView, useModelNamedBelow, useReportActivityStatus } from '@/hooks/useActivityRow';
import { useAssistantStatus } from '@/hooks/useAssistantStatus';
import { useBackgroundSessionWork } from '@/hooks/useBackgroundSessionWork';
import { useKeybind } from '@/hooks/useKeybind';
import { useStatusModelName } from '@/hooks/useStatusModelName';
import { useConfigStore } from '@/stores/useConfigStore';
import { useChatSessionSelection } from './chatColumnSession';
import { selectNamesModel } from './composer/state/activityRow';
import { StatusRow } from './StatusRow';

export const StatusRowContainer: React.FC = React.memo(() => {
    const { activeModel, working } = useAssistantStatus();
    const currentAgentName = useConfigStore((state) => state.currentAgentName);
    const backgroundWork = useBackgroundSessionWork();
    const { sessionId } = useChatSessionSelection();
    const namesModel = useActivityRowView(selectNamesModel);
    const card = useActivityRowView((view) => view.card);

    useKeybind('background_session_work', () => {
        if (!working.canBackground) return false;
        backgroundWork();
    });

    const statusModelName = useStatusModelName(activeModel);
    const namedBelow = useModelNamedBelow(sessionId);
    const modelName = namedBelow ? '' : statusModelName;
    useReportActivityStatus({
        session: sessionId,
        working: working.isWorking,
        model: modelName,
        retrying: working.retryInfo !== null,
    });

    return (
        <StatusRow
            isWorking={working.isWorking}
            status={working.status}
            isGenericStatus={working.isGenericStatus}
            isWaitingForPermission={working.isWaitingForPermission}
            abortActive={working.abortActive}
            retryInfo={working.retryInfo}
            agentName={currentAgentName}
            modelName={namesModel ? modelName : null}
            providerId={activeModel?.providerId ?? null}
            onBackground={working.canBackground ? backgroundWork : undefined}
            card={card}
        />
    );
});

StatusRowContainer.displayName = 'StatusRowContainer';
