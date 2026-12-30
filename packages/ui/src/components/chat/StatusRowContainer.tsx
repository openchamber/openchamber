import React from 'react';

import { useActivityRowView, useReportActivityStatus } from '@/hooks/useActivityRow';
import { useAssistantStatus } from '@/hooks/useAssistantStatus';
import { useBackgroundSessionWork } from '@/hooks/useBackgroundSessionWork';
import { useKeybind } from '@/hooks/useKeybind';
import { useConfigStore } from '@/stores/useConfigStore';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { useChatSessionSelection } from './chatColumnSession';
import { selectNamesModel } from './composer/state/activityRow';
import { StatusRow } from './StatusRow';

export const StatusRowContainer: React.FC = React.memo(() => {
    const { activeModel, working } = useAssistantStatus();
    const currentAgentName = useConfigStore((state) => state.currentAgentName);
    const providers = useConfigStore((state) => state.providers);
    const backgroundWork = useBackgroundSessionWork();
    const { sessionId } = useChatSessionSelection();
    const namesModel = useActivityRowView(selectNamesModel);
    const card = useActivityRowView((view) => view.card);

    useKeybind('background_session_work', () => {
        if (!working.canBackground) return false;
        backgroundWork();
    });

    const modelDisplayName = React.useMemo(() => {
        if (!activeModel) {
            return null;
        }
        const provider = providers.length > 0
            ? providers.find((candidate) => candidate.id === activeModel.providerId)
            : undefined;
        return getProviderModelDisplayName(provider, activeModel.modelId) || null;
    }, [activeModel, providers]);
    const providerId = activeModel?.providerId ?? null;
    useReportActivityStatus({
        session: sessionId,
        working: working.isWorking,
        model: modelDisplayName,
        providerId,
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
            modelName={namesModel ? modelDisplayName : null}
            providerId={providerId}
            onBackground={working.canBackground ? backgroundWork : undefined}
            card={card}
        />
    );
});

StatusRowContainer.displayName = 'StatusRowContainer';
