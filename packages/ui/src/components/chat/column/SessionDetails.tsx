import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { MachineIcon } from '@/components/icon/MachineIcon';
import { formatSessionActivityDuration } from '@/components/session/sessionActivityDurationFormat';
import { useSessionProjectLabel } from '@/components/session/useSessionProjectLabel';
import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { useDurationTickerNow } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { formatDateTimeForPreference } from '@/lib/timeFormat';
import { getBtwSessionID } from '@/lib/sessionBtwMetadata';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionTurnActivityDetails } from '@/sync/global-session-status';
import { useSessionActivityStartedAt } from '@/sync/session-activity-timing';
import { useSessionFinishedTurnDurationMs } from '@/sync/session-turn-duration';
import { useSessionMessageRecords } from '@/sync/sync-context';
import { attachSyntheticContext } from '../lib/attachSyntheticContext';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import { useMobileAutocompleteMaxHeight } from '../useMobileAutocompleteMaxHeight';
import { useReadOnlySessionMeta } from './useReadOnlySessionMeta';

const MARK_CLASS = 'size-4';

const DetailLine: React.FC<{ mark: React.ReactNode; spoken?: string; end?: React.ReactNode; children: React.ReactNode }> = ({ mark, spoken, end, children }) => (
    <div className="flex items-start gap-3 py-2.5">
        <span className="flex h-[1lh] w-4 shrink-0 items-center justify-center text-muted-foreground">{mark}</span>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {spoken ? <><span className="sr-only">{spoken}</span><span aria-hidden="true">{children}</span></> : children}
        </div>
        {end}
    </div>
);

const Aside: React.FC<{ children: string }> = ({ children }) => <span className="text-muted-foreground tabular-nums">{` · ${children}`}</span>;

const RunningFor: React.FC<{ startedAt: number }> = ({ startedAt }) => {
    const { t } = useI18n();
    const now = useDurationTickerNow(true);
    return <Aside>{t('sessions.sidebar.session.status.activeFor', { duration: formatSessionActivityDuration(now - startedAt, t) })}</Aside>;
};

const LastTurn: React.FC<{ durationMs: number }> = ({ durationMs }) => {
    const { t } = useI18n();
    return <Aside>{t('sessions.sidebar.session.status.lastTurnDuration', { duration: formatSessionActivityDuration(durationMs, t) })}</Aside>;
};

const LoadedLastTurn: React.FC<{ sessionId: string; directory: string | undefined }> = ({ sessionId, directory }) => {
    const records = useSessionMessageRecords(sessionId, directory);
    const turn = React.useMemo(() => (
        projectTurnRecords(attachSyntheticContext(records), { mergeHiddenUserTurns: true }).turns.filter(({ assistantMessages }) => assistantMessages.length > 0).at(-1)
    ), [records]);
    const reply = turn?.assistantMessages.at(-1)?.info;
    if (turn?.startedAt === undefined || reply?.role !== 'assistant' || reply.finish !== 'stop' || reply.time.completed === undefined) return null;
    const durationMs = reply.time.completed - turn.startedAt;
    return durationMs > 0 ? <LastTurn durationMs={Math.round(durationMs / 1000) * 1000} /> : null;
};

const TurnTime: React.FC<{ sessionId: string; directory: string | undefined }> = ({ sessionId, directory }) => {
    const btwSessionId = useGlobalSessionsStore((state) => getBtwSessionID(state.entityById.get(sessionId)));
    const { activity, sourceSessionId } = useSessionTurnActivityDetails(sessionId, btwSessionId);
    const startedAt = useSessionActivityStartedAt(sourceSessionId ?? sessionId);
    const finishedMs = useSessionFinishedTurnDurationMs(sourceSessionId ?? sessionId);
    if (activity) return startedAt === undefined ? null : <RunningFor startedAt={startedAt} />;
    return finishedMs === undefined ? <LoadedLastTurn sessionId={sessionId} directory={directory} /> : <LastTurn durationMs={finishedMs} />;
};

const useStartTime = (createdAt: number): string => {
    const preference = useUIStore((state) => state.timeFormatPreference);
    const started = new Date(createdAt);
    const now = new Date();
    const sameYear = started.getFullYear() === now.getFullYear();
    const today = sameYear && started.getMonth() === now.getMonth() && started.getDate() === now.getDate();
    return formatDateTimeForPreference(started, preference, {
        hour: 'numeric',
        minute: '2-digit',
        ...(!today && { day: 'numeric', month: 'short' }),
        ...(!sameYear && { year: 'numeric' }),
    });
};

export const SessionDetails: React.FC<{
    id: string;
    namesId: string;
    sessionId: string;
    directory: string | undefined;
    folderInBanner: boolean;
    archivedSpace: boolean;
    onClose: () => void;
}> = ({ id, namesId, sessionId, directory, folderInBanner, archivedSpace, onClose }) => {
    const { t } = useI18n();
    const card = React.useRef<HTMLDivElement>(null);
    useMobileAutocompleteMaxHeight(card, true, undefined, undefined, 'activity');
    const meta = useReadOnlySessionMeta({ sessionId, directory, folderInBanner, archivedSpace, hideReturnToParent: true, childrenOnly: false });
    const ownDirectory = meta?.directory ?? null;
    const projectLabel = useSessionProjectLabel(sessionId, ownDirectory);
    const nodeId = nodeIdOfLocation(ownDirectory);
    const machineName = useNodeMark(nodeId)?.name;
    const startTime = useStartTime(meta?.createdAt ?? 0);
    if (!meta) return null;
    const { agentName, modelName, effort, providerID, branch } = meta;
    const project = meta.isChatContext ? null : projectLabel;
    const agentMark = <Icon name="ai-agent" className={MARK_CLASS} aria-hidden="true" />;

    return (
        <div className="chat-input-column pointer-events-none absolute inset-x-0 bottom-full mb-2">
            <div
                ref={card}
                id={id}
                role="group"
                aria-labelledby={namesId}
                data-session-details=""
                className="oc-glass-popover oc-glass-floating [--oc-glass-opacity:96%]! pointer-events-auto max-h-[min(55dvh,30rem,var(--oc-activity-space,100dvh))] overflow-y-auto overscroll-contain rounded-xl border border-black/[0.06] px-3 py-1 text-[length:var(--text-meta)] leading-snug text-foreground transition-[opacity,translate] duration-[180ms] ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none dark:border-white/[0.08]"
            >
                <DetailLine
                    mark={providerID ? <ProviderLogo providerId={providerID} alt="" className={MARK_CLASS} fallback={agentMark} /> : agentMark}
                    end={(
                        <button
                            type="button"
                            data-session-details-close=""
                            onClick={onClose}
                            aria-label={t('dialog.common.actions.close')}
                            className="oc-control-focus -me-2.5 -my-[calc((2.25rem-1lh)/2)] flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none touch-manipulation hover:text-foreground active:text-foreground"
                        >
                            <Icon name="close" className={MARK_CLASS} aria-hidden="true" />
                        </button>
                    )}
                >
                    <div dir="auto" className="oc-ui-start-align">
                        {[agentName, modelName].filter(Boolean).join(' · ')}
                        {effort ? <span className="text-muted-foreground">{` / ${effort}`}</span> : null}
                    </div>
                </DetailLine>
                {project || branch ? (
                    <DetailLine
                        mark={<Icon name={branch ? 'git-branch' : 'folder'} className={MARK_CLASS} aria-hidden="true" />}
                        spoken={branch ? [project, `${t('chat.chatInput.branch')}: ${branch}`].filter(Boolean).join(' · ') : undefined}
                    >
                        {project ? <bdi>{project}</bdi> : null}
                        {project && branch ? <span className="text-muted-foreground">{' · '}</span> : null}
                        {branch ? <bdi dir="ltr">{branch}</bdi> : null}
                    </DetailLine>
                ) : null}
                {nodeId ? (
                    <DetailLine
                        mark={<MachineIcon nodeId={nodeId} className={MARK_CLASS} aria-hidden="true" />}
                        spoken={machineName ? `${t('sessions.sidebar.group.machine')}: ${machineName}` : undefined}
                    >
                        {machineName ? <bdi>{machineName}</bdi> : t('sessions.sidebar.group.machine')}
                    </DetailLine>
                ) : null}
                {meta.createdAt !== undefined ? (
                    <DetailLine mark={<Icon name="time" className={MARK_CLASS} aria-hidden="true" />}>
                        {t('chat.sessionDetails.started', { time: startTime })}
                        <TurnTime sessionId={sessionId} directory={directory} />
                    </DetailLine>
                ) : null}
            </div>
        </div>
    );
};
