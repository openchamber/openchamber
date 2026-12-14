import React from 'react';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useSessionMessages, useSessionSelector } from '@/sync/sync-context';
import { opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { subagentAgent, subagentDescription } from '@/lib/opencode/tools';
import { toBackgroundSubagentPart, toStoppedSubagentPart, type BackgroundSubagentPhase } from '../backgroundSubagentPart';
import { findSubagentCancellation, findSubagentRun, readBackgroundSubagentChildID } from '@/lib/opencode/subagent-run';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { ToolRowControllerProps, ToolRowHeader } from './types';
import { useSubagentChildSessionId } from './subagentChildSession';
import { ToolPartContent } from './ToolPartContent';

const selectAgent = (session: Session | undefined) => session?.agent;
const selectModelKey = (session: Session | undefined) => (
    session?.model?.providerID && session.model.id
        ? `${session.model.providerID}\0${session.model.id}`
        : undefined
);

export const SubagentToolPartContent: React.FC<ToolRowControllerProps> = ({ Content = ToolPartContent, ...props }) => {
    const { t } = useI18n();
    const directory = useEffectiveDirectory();
    const childSessionID = useSubagentChildSessionId(props.part, directory ?? '');
    const backgroundChildID = readBackgroundSubagentChildID(props.part);
    const status = props.part.state.status;
    const needsMessages = backgroundChildID !== undefined || status === 'error';
    const messages = useSessionMessages(needsMessages ? props.part.sessionID : '', directory);
    const run = React.useMemo(
        () => (backgroundChildID ? findSubagentRun(messages, backgroundChildID) : undefined),
        [backgroundChildID, messages],
    );
    const liveChildAgent = useSessionSelector(childSessionID, directory ?? undefined, selectAgent);
    const liveChildModelKey = useSessionSelector(childSessionID, directory ?? undefined, selectModelKey);
    const listedChildAgent = useGlobalSessionsStore((state) => (childSessionID && !liveChildAgent ? state.entityById.get(childSessionID)?.agent : undefined));
    const listedChildModelKey = useGlobalSessionsStore((state) => (childSessionID && !liveChildModelKey ? selectModelKey(state.entityById.get(childSessionID)) : undefined));
    const childAgent = liveChildAgent ?? listedChildAgent;
    const childModelKey = liveChildModelKey ?? listedChildModelKey;
    const [providerID, modelID] = childModelKey ? childModelKey.split('\0') : [];
    const model = useConfigStore(React.useCallback((state) => {
        if (!providerID || !modelID) return undefined;
        const provider = state.providers.find((entry) => entry.id === providerID);
        return getProviderModelDisplayName(provider, modelID) || undefined;
    }, [modelID, providerID]));
    const agent = subagentAgent(props.part.state.input) ?? run?.agent ?? childAgent;
    const stoppedByUser = React.useMemo(
        () => childSessionID !== undefined && findSubagentCancellation(messages, childSessionID),
        [childSessionID, messages],
    );
    const backgroundRunning = useGlobalSessionStatusStore((state) => backgroundChildID !== undefined && state.activeSessionIds.has(backgroundChildID));
    const [stopping, setStopping] = React.useState(false);

    const backgroundPhase = React.useMemo((): BackgroundSubagentPhase | undefined => {
        if (!backgroundChildID) return undefined;
        if (run) return { kind: 'finished', run };
        return backgroundRunning ? { kind: 'running' } : { kind: 'unknown' };
    }, [backgroundChildID, backgroundRunning, run]);

    const part = React.useMemo(() => {
        if (backgroundPhase) return toBackgroundSubagentPart(props.part, backgroundPhase);
        return stoppedByUser ? toStoppedSubagentPart(props.part, t('chat.toolPart.background.stoppedNotice')) : props.part;
    }, [backgroundPhase, props.part, stoppedByUser, t]);

    const isRunning = backgroundPhase ? backgroundPhase.kind === 'running' : status === 'running';
    const description = subagentDescription(props.part.state.input);
    const stop = React.useCallback(() => {
        if (!childSessionID) return;
        setStopping(true);
        opencodeClient.stopSubagent({
            sessionID: props.part.sessionID,
            directory,
            childSessionID,
            description,
        }).catch(() => {
            setStopping(false);
            toast.error(t('chat.toolPart.subagent.stopFailed'));
        });
    }, [childSessionID, description, directory, props.part.sessionID, t]);

    const stopped = backgroundPhase
        ? backgroundPhase.kind === 'finished' && backgroundPhase.run.state === 'cancelled'
        : stoppedByUser;
    const header: ToolRowHeader = {
        label: stopped ? 'stopped' : backgroundPhase?.kind === 'running' ? 'background' : undefined,
        durationUnknown: backgroundPhase?.kind === 'unknown',
        stop: isRunning && childSessionID && !stopping
            ? { onStop: stop, ariaLabel: t('chat.toolPart.subagent.stop') }
            : undefined,
    };

    return <Content {...props} part={part} header={header} subagentSessionId={childSessionID} subagentName={agent} subagentModel={model} />;
};
