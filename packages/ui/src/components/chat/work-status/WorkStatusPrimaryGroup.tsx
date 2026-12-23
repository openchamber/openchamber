import { machineGlyphs } from '@/lib/locations/machine-icons';
import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { useGitStore } from '@/stores/useGitStore';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useNestedGitDirectory } from '@/hooks/useNestedGitDirectory';
import { useWorktreeBootstrapPending } from '@/hooks/useWorktreeBootstrapPending';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { useFreshestSourceControlVisualSummaryForBranch } from '@/stores/useGitHubPrStatusStore';
import { useSessionMessagesSelector } from '@/sync/sync-context';
import { useContextWindowLimits } from '@/hooks/useContextWindowLimits';
import { useUIStore } from '@/stores/useUIStore';
import { useSpaceNameOf } from '@/lib/spaces/space-mark';
import { useSessionProjectLabel } from '@/components/session/useSessionProjectLabel';
import { useDraftRemoteTarget } from '@/lib/locations/useDraftRemoteTarget';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { panelContentDirectory } from '@/lib/spaces/space-creation-requests';
import { resolveUsageTone } from '@/lib/quota';
import { sessionEvents } from '@/lib/sessionEvents';
import { normalizePath } from '@/lib/pathNormalization';
import { computeContextUsage, computeLastReplyCacheHit } from './contextUsage';
import { formatCost } from './subagentCost';
import { useSubagentCostRollup } from './useSubagentCostRollup';
import { SESSION_COST_LEVEL_COLOR, sessionCostLevel } from './sessionCostLevel';
import { selectSessionCostSettings, useSessionCostSettingsStore } from '@/stores/useSessionCostSettingsStore';
import {
  WorkStatusCallout,
  WorkStatusMeter,
  WorkStatusNote,
  WorkStatusPill,
  WorkStatusRow,
  WorkStatusSection,
  WorkStatusValue,
} from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { WorkStatusTouchContext } from './touchContext';
import { WorkStatusWarmingToggle } from './WorkStatusWarmingToggle';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { formatChangeRequestReference } from '@/lib/source-control/providers/terminology';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import { PrChecksValue } from './PrChecksValue';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { useOpenTrackerItem } from '@/components/sourceBoard/openTrackerItem';
import { useLeaveWorkStatus } from './leaveWorkStatus';
import { prChecksTooltip } from './prChecks';
import { resolvePrRowTarget } from './prRowTarget';
import { isVSCodeRuntime } from '@/lib/desktop';
import { openExternalUrl } from '@/lib/url';
import { DiffCount } from '@/components/ui/diff-count';
import { useWorkStatusGoalObjective } from './goalObjective';

type Props = {
  sessionId: string | null;
  directory: string | null;
  goalRow: React.ReactNode;
  showSession: boolean;
  showRepository: boolean;
  mergedAt: 'session' | 'repository' | null;
  children: (sections: { session: React.ReactNode; repository: React.ReactNode }) => React.ReactNode;
};

const formatPercent = (percent: number): string => `${Math.min(percent, 999).toFixed(1)}%`;
const UNKNOWN_PERCENT = '\u2014';

export const WorkStatusPrimaryGroup: React.FC<Props> = ({ sessionId, directory, goalRow, showSession, showRepository, mergedAt, children }) => {
  const { t } = useI18n();
  const touch = React.useContext(WorkStatusTouchContext);
  const mobile = useMobileAppActions();
  const isVSCode = isVSCodeRuntime();
  const leaveWorkStatus = useLeaveWorkStatus();
  const openTrackerItem = useOpenTrackerItem();
  const { git } = useRuntimeAPIs();
  const ensureStatus = useGitStore((state) => state.ensureStatus);
  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const clearDiffCache = useGitStore((state) => state.clearDiffCache);

  const draftSpace = useDraftRemoteTarget();
  const repositoryDirectory = sessionId ? directory : panelContentDirectory(draftSpace, directory);
  const { gitDirectory } = useNestedGitDirectory(repositoryDirectory, { enabled: showRepository });

  const gitStatus = useGitStore(
    React.useCallback(
      (state) => (gitDirectory ? state.directories.get(gitDirectory)?.status ?? null : null),
      [gitDirectory],
    ),
  );

  const worktreeCreationPending = useWorktreeBootstrapPending(gitDirectory);
  const [postBootstrapRefreshDirectory, setPostBootstrapRefreshDirectory] = React.useState<string | null>(null);
  const awaitingPostBootstrapStatus = postBootstrapRefreshDirectory !== null
    && postBootstrapRefreshDirectory === gitDirectory;

  React.useEffect(() => {
    if (!showRepository || !gitDirectory || !git) return;
    if (worktreeCreationPending) {
      setPostBootstrapRefreshDirectory(gitDirectory);
      return;
    }
    if (awaitingPostBootstrapStatus) {
      let cancelled = false;
      void runBackgroundNetworkTask(() => fetchStatus(gitDirectory, git, {
        force: true,
        silent: true,
        throwOnError: true,
      }))
        .then(() => {
          if (!cancelled) {
            setPostBootstrapRefreshDirectory((current) => (current === gitDirectory ? null : current));
          }
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    void runBackgroundNetworkTask(() => ensureStatus(gitDirectory, git));
  }, [gitDirectory, git, ensureStatus, fetchStatus, showRepository, worktreeCreationPending, awaitingPostBootstrapStatus]);

  React.useEffect(() => {
    if (!showRepository || !gitDirectory || !git) return;
    return sessionEvents.onGitRefreshHint((hint) => {
      if (normalizePath(hint.directory) !== normalizePath(gitDirectory)) return;
      if (hint.paths?.length) {
        clearDiffCache(gitDirectory, hint.paths);
      }
      void fetchStatus(gitDirectory, git, { silent: true });
    });
  }, [clearDiffCache, gitDirectory, fetchStatus, git, showRepository]);

  const branch = gitStatus?.current?.trim() || null;

  const nestedRepoLabel = React.useMemo(() => {
    if (!repositoryDirectory || !gitDirectory || gitDirectory === repositoryDirectory) return null;
    const rootPrefix = `${repositoryDirectory}/`;
    return gitDirectory.startsWith(rootPrefix) ? gitDirectory.slice(rootPrefix.length) : gitDirectory;
  }, [gitDirectory, repositoryDirectory]);

  const spaceName = useSpaceNameOf(directory);
  const machineMark = useNodeMark(nodeIdOfLocation(directory));
  const machineName = machineMark ? machineMark.name || t('sessions.sidebar.grouping.machineUnnamed') : null;
  const projectLabel = useSessionProjectLabel(sessionId, directory);

  const prSummary = useFreshestSourceControlVisualSummaryForBranch(gitDirectory, branch);
  const prUrl = prSummary?.url ?? null;
  const prDescriptor = useSourceControlProvider(prSummary?.provider);
  const prTerm = prDescriptor.terminology.changeRequest;

  const { context: contextLimit } = useContextWindowLimits(sessionId, directory ?? undefined);

  const selectContextMetrics = React.useCallback(
    (messages: Parameters<typeof computeContextUsage>[0]) => ({
      contextUsage: computeContextUsage(messages, contextLimit),
      lastReplyCacheHit: computeLastReplyCacheHit(messages),
    }),
    [contextLimit],
  );
  const { contextUsage, lastReplyCacheHit } = useSessionMessagesSelector(
    showSession ? (sessionId ?? '') : '',
    directory ?? undefined,
    selectContextMetrics,
    (prev, next) => {
      if (prev.lastReplyCacheHit !== next.lastReplyCacheHit) return false;
      const a = prev.contextUsage;
      const b = next.contextUsage;
      if (a === b) return true;
      if (!a || !b || a.state !== b.state || a.limit !== b.limit) return false;
      return a.state === 'compacted' || (b.state === 'measured' && a.totalTokens === b.totalTokens);
    },
  );

  const openContextSurface = useUIStore((state) => state.openContextSurface);
  const openContextOverview = useUIStore((state) => state.openContextOverview);
  const openContextPanelTab = useUIStore((state) => state.openContextPanelTab);
  const openSurface = React.useCallback(
    (mode: 'git' | 'pr') => {
      if (!directory) return;
      if (isVSCode) {
        if (mode === 'pr' && prUrl) void openExternalUrl(prUrl);
        return;
      }
      if (mobile) {
        if (mode === 'git') mobile.openChanges();
        else if (prUrl) {
          openTrackerItem(prUrl, directory);
          leaveWorkStatus?.();
        }
        return;
      }
      if (mode === 'pr') openContextPanelTab(directory, { mode: 'pr' });
      else openContextSurface(directory, mode);
    },
    [directory, isVSCode, leaveWorkStatus, mobile, openContextPanelTab, openContextSurface, openTrackerItem, prUrl],
  );
  const openPr = resolvePrRowTarget({ directory, prUrl, mobile: Boolean(mobile), vscode: isVSCode })
    ? () => openSurface('pr')
    : undefined;
  const openContext = React.useCallback(() => {
    if (directory) openContextOverview(directory);
  }, [directory, openContextOverview]);

  const openChanges = React.useCallback(() => {
    if (!directory) return;
    if (mobile) mobile.openChanges();
    else openContextPanelTab(directory, { mode: 'diff', diffScope: 'working' });
  }, [directory, mobile, openContextPanelTab]);

  const changed = React.useMemo(() => {
    if (worktreeCreationPending || awaitingPostBootstrapStatus) return null;
    const files = gitStatus?.files ?? [];
    if (files.length === 0) return null;
    const stats = gitStatus?.diffStats;
    let additions = 0;
    let deletions = 0;
    if (stats) {
      for (const entry of [...Object.values(stats.staged ?? {}), ...Object.values(stats.working ?? {})]) {
        additions += entry?.insertions ?? 0;
        deletions += entry?.deletions ?? 0;
      }
    }
    return { files: files.length, additions, deletions, hasStats: Boolean(stats) };
  }, [gitStatus?.files, gitStatus?.diffStats, worktreeCreationPending, awaitingPostBootstrapStatus]);

  const attentionReason = gitStatus?.attentionReason
    ?? (gitStatus?.rebaseInProgress ? 'rebase' : null)
    ?? (gitStatus?.mergeInProgress ? 'merge' : null);
  const attentionLabel = attentionReason === 'merge' ? t('chat.workStatus.attention.merge')
    : attentionReason === 'rebase' ? t('chat.workStatus.attention.rebase')
      : attentionReason === 'cherry-pick' ? t('chat.workStatus.attention.cherryPick')
        : attentionReason === 'revert' ? t('chat.workStatus.attention.revert')
          : attentionReason === 'bisect' ? t('chat.workStatus.attention.bisect')
            : null;

  const usagePercent = contextUsage?.state === 'measured' ? contextUsage.percent : null;
  const usageTone = usagePercent === null ? null : resolveUsageTone(Math.round(usagePercent));
  const meterColor = usageTone === 'critical' ? 'var(--status-error)'
    : usageTone === 'warn' ? 'var(--status-warning)'
      : 'var(--muted-foreground)';

  const { totalCost, ownCost, subagentCost, subagentCount } = useSubagentCostRollup(sessionId);
  const cost = totalCost !== null && totalCost > 0 ? totalCost : null;
  const costSettings = useSessionCostSettingsStore(selectSessionCostSettings);
  const costLevel = cost !== null && costSettings.sessionCostAlertsEnabled
    ? sessionCostLevel(cost, { warn: costSettings.sessionCostWarnThreshold, critical: costSettings.sessionCostCriticalThreshold })
    : null;
  const showCostBreakdown = cost !== null && subagentCount > 0 && subagentCost > 0;
  const hasGoal = useWorkStatusGoalObjective(sessionId, directory) !== null;
  const hasSession = showSession && (contextUsage !== null || cost !== null || hasGoal);
  const hasRepository = showRepository && Boolean(spaceName || machineName || branch || changed || prSummary || attentionLabel);

  useReportWorkStatusPresence('session-repository', hasSession || hasRepository);

  const contextValue = (
    <>
      <WorkStatusWarmingToggle sessionId={sessionId} directory={directory} />
      <WorkStatusValue>
        {usagePercent !== null ? formatPercent(usagePercent) : UNKNOWN_PERCENT}
        {cost !== null ? (
          <>
            {' · '}
            <span style={costLevel ? { color: SESSION_COST_LEVEL_COLOR[costLevel] } : undefined}>{formatCost(cost)}</span>
          </>
        ) : null}
      </WorkStatusValue>
    </>
  );
  const cacheHitText = lastReplyCacheHit !== null ? `${lastReplyCacheHit.toFixed(1)}%` : null;
  const costBreakdown = t('chat.workStatus.cost.breakdown', {
    session: formatCost(ownCost),
    subagents: formatCost(subagentCost),
  }).split(' · ').map((part, index, parts) => (
    <React.Fragment key={part}>
      <span className="whitespace-nowrap">{index < parts.length - 1 ? `${part} ·` : part}</span>
      {index < parts.length - 1 ? ' ' : null}
    </React.Fragment>
  ));
  const sessionRows = (
    <>
      {contextUsage !== null ? (
        <>
          <WorkStatusRow
            icon="donut-chart"
            onClick={directory && !mobile && !isVSCode ? openContext : undefined}
            ariaLabel={t('chat.workStatus.action.openContext')}
            label={touch ? t('chat.workStatus.context.label') : (
              <span className="flex min-w-0 items-center gap-2">
                <span className="shrink-0">{t('chat.workStatus.context.label')}</span>
                <WorkStatusMeter inline percent={usagePercent ?? 0} color={meterColor} />
              </span>
            )}
            value={contextValue}
          />
          {touch ? <WorkStatusMeter percent={usagePercent ?? 0} color={meterColor} /> : null}
          {contextUsage.state === 'compacted' ? (
            <WorkStatusNote tooltip={t('contextUsage.compacted.description')}>{t('contextUsage.compacted.short')}</WorkStatusNote>
          ) : null}
          {touch && showCostBreakdown ? <WorkStatusNote>{costBreakdown}</WorkStatusNote> : null}
          {!touch && (showCostBreakdown || cacheHitText !== null) ? (
            <div className="mx-1 mb-1 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-[0.6875rem] leading-4 tabular-nums text-muted-foreground">
              {cacheHitText !== null ? (
                <Tooltip delayDuration={300}>
                  <TooltipTrigger asChild>
                    <span tabIndex={0} className="shrink-0">{t('chat.workStatus.replyCacheShort', { value: cacheHitText })}</span>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={4}>
                    <span className="flex flex-col gap-0.5">
                      <span>{t('chat.workStatus.replyCacheHit')}</span>
                      <span className="text-muted-foreground">{t('chat.workStatus.replyCacheHitDescription')}</span>
                    </span>
                  </TooltipContent>
                </Tooltip>
              ) : null}
              <span className={cacheHitText === null ? 'ms-auto min-w-0' : 'min-w-0'}>{showCostBreakdown ? costBreakdown : null}</span>
            </div>
          ) : null}
        </>
      ) : null}
      {cacheHitText !== null && (touch || contextUsage === null) ? (
        <WorkStatusRow
          icon="database-2"
          label={t('chat.workStatus.replyCacheHit')}
          tooltip={t('chat.workStatus.replyCacheHitDescription')}
          value={<WorkStatusValue>{cacheHitText}</WorkStatusValue>}
        />
      ) : null}
      {goalRow}
    </>
  );

  const prChecks = prSummary?.checks && prSummary.checks.total > 0 ? prSummary.checks : null;
  const repositoryRows = (
    <>
      {attentionLabel ? <WorkStatusCallout>{attentionLabel}</WorkStatusCallout> : null}

      {!touch && projectLabel ? <WorkStatusRow icon="folder" label={projectLabel} labelDir="auto" /> : null}
      {spaceName ? <WorkStatusRow icon="instance" label={spaceName} labelDir="auto" tooltip={t('sessions.sidebar.group.space')} /> : null}
      {machineName ? <WorkStatusRow icon={machineGlyphs[machineMark?.icon ?? 'server']} label={machineName} labelDir="auto" tooltip={t('sessions.sidebar.group.machine')} /> : null}

      {branch ? (
        <WorkStatusRow
          icon="git-branch"
          onClick={directory && !isVSCode ? () => openSurface('git') : undefined}
          ariaLabel={t('chat.workStatus.action.openGit')}
          label={branch}
          labelDir="ltr"
          value={(gitStatus?.ahead ?? 0) > 0 || (gitStatus?.behind ?? 0) > 0 ? (
            <>
              {(gitStatus?.ahead ?? 0) > 0
                ? <WorkStatusValue tone="muted">{`↑${gitStatus?.ahead}`}</WorkStatusValue> : null}
              {(gitStatus?.behind ?? 0) > 0
                ? <WorkStatusValue tone="muted">{`↓${gitStatus?.behind}`}</WorkStatusValue> : null}
            </>
          ) : undefined}
        />
      ) : null}

      {nestedRepoLabel ? (
        <WorkStatusRow
          icon="folder"
          onClick={directory && !isVSCode ? () => openSurface('git') : undefined}
          ariaLabel={t('chat.workStatus.action.openGit')}
          label={nestedRepoLabel}
          labelDir="ltr"
          muted
        />
      ) : null}

      {changed ? (
        <WorkStatusRow
          icon="file-edit"
          onClick={directory && !isVSCode ? openChanges : undefined}
          ariaLabel={t('chat.workStatus.action.openChanges')}
          label={changed.files === 1
            ? t('chat.workStatus.git.changedFileSingle', { count: changed.files })
            : t('chat.workStatus.git.changedFilePlural', { count: changed.files })}
          value={changed.hasStats && (changed.additions > 0 || changed.deletions > 0) ? (
            <DiffCount added={changed.additions} removed={changed.deletions} />
          ) : undefined}
        />
      ) : null}

      {prSummary ? (
        <>
          <WorkStatusRow
            icon="git-pull-request"
            onClick={openPr}
            ariaLabel={t(changeRequestCopy('chat.workStatus.action.openPr', prTerm))}
            iconColor={`var(--pr-${prSummary.visualState})`}
            label={prSummary.title ?? t(changeRequestCopy('chat.workStatus.pr.untitled', prTerm))}
            labelDir={prSummary.title ? 'auto' : undefined}
            tooltip={!touch && prChecks ? prChecksTooltip(prChecks, t) : undefined}
            value={(
              <>
                {!touch && prChecks ? <PrChecksValue checks={prChecks} /> : null}
                <WorkStatusPill
                  color={`var(--pr-${prSummary.visualState})`}
                  background={`color-mix(in srgb, var(--pr-${prSummary.visualState}) 18%, transparent)`}
                >
                  {prSummary.draft ? t('chat.workStatus.pr.draft') : formatChangeRequestReference(prDescriptor, prSummary.number)}
                </WorkStatusPill>
              </>
            )}
          />
          {touch && prChecks ? (
            <WorkStatusRow
              icon="checkbox-circle"
              onClick={openPr}
              ariaLabel={t(changeRequestCopy('chat.workStatus.action.openPr', prTerm))}
              label={t('chat.workStatus.pr.checks')}
              muted
              tooltip={prChecksTooltip(prChecks, t)}
              value={<PrChecksValue checks={prChecks} />}
            />
          ) : null}
        </>
      ) : null}
    </>
  );

  const sessionTitle = t('chat.workStatus.section.session');
  const projectTitle = t('chat.workStatus.section.project');
  if (!touch && mergedAt && hasSession && hasRepository) {
    const combined = (
      <WorkStatusSection title={`${projectTitle} · ${sessionTitle}`} headless>
        {repositoryRows}
        <div aria-hidden className="h-1.5 shrink-0" />
        {sessionRows}
      </WorkStatusSection>
    );
    return children(mergedAt === 'session' ? { session: combined, repository: null } : { session: null, repository: combined });
  }
  return children({
    session: hasSession ? (
      <WorkStatusSection title={sessionTitle} headless={!touch}>
        {sessionRows}
      </WorkStatusSection>
    ) : null,
    repository: hasRepository ? (
      <WorkStatusSection title={projectTitle} subject={touch ? projectLabel : undefined} headless={!touch}>
        {repositoryRows}
      </WorkStatusSection>
    ) : null,
  });
};
