import React from 'react';

import type { IconName } from '@/components/icon/icons';
import { useI18n, type I18nKey } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { shownEffortLabel } from '@/components/chat/mobileControlsUtils';
import { modelVariantNames } from '@/lib/modelVariants';
import { findCatalogModel } from '@/lib/opencode/model';
import type { SubagentRun } from '@/lib/opencode/subagent-run';
import { formatSubagentAgent } from '@/lib/sessionDisplayTitle';
import { useSubagentReports } from './useSubagentReports';
import { upstreamKeyOf } from '@/lib/locations/location';
import { normalizePath } from '@/lib/pathNormalization';
import { isWorkflowAgentSession } from '@/lib/sessionWorkflowMetadata';
import { useSessionWorkflowRuns } from '@/lib/workflows/store';
import { useConfigStore } from '@/stores/useConfigStore';
import { resolveGlobalSessionDirectory } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { sessionReadDirectory } from '@/sync/session-read-directory';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useBackgroundWorkSessionIds, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useAllSessionStatuses, useChildStoreManager, useDirectorySync } from '@/sync/sync-context';
import type { State } from '@/sync/types';
import { reportFirstLine } from './subagentActivity';
import { useSessionsWithListedChildren, useSubagentCostRollup } from './useSubagentCostRollup';

export type SubagentRow = {
  child: Session;
  blocked: boolean;
  asked: boolean;
  busy: boolean;
  waitingOnBackground: boolean;
  failed: boolean;
  done: boolean;
  finished: boolean;
  detached: boolean;
  identity: string;
  agent: string | undefined;
  modelName: string | undefined;
  effort: string | null;
  cost: number;
  tokens: number;
  run: SubagentRun | null;
  reportLine: string | null;
};


type SubagentRowLook = { icon: IconName; color: string | undefined; labelKey: I18nKey | null };

const sessionTokenTotal = (child: Session): number => {
  const tokens: Session['tokens'] | undefined = child.tokens;
  if (!tokens) return 0;
  return tokens.input + tokens.output + tokens.reasoning + (tokens.cache?.write ?? 0);
};

export const subagentElapsedMs = (child: Session): number => Math.max(0, (child.time.idle ?? child.time.updated) - child.time.created);

export const subagentRowLook = (row: SubagentRow): SubagentRowLook => {
  if (row.blocked) return { icon: 'alert', color: 'var(--status-warning)', labelKey: 'chat.workStatus.subagent.needsPermission' };
  if (row.asked) return { icon: 'alert', color: 'var(--status-warning)', labelKey: 'chat.workStatus.subagent.askedQuestion' };
  if (row.busy) return { icon: 'record-circle', color: 'var(--status-info)', labelKey: 'chat.workStatus.subagent.working' };
  if (row.failed) return { icon: 'close-circle', color: 'var(--status-error)', labelKey: 'chat.workStatus.subagent.failed' };
  if (row.done) return { icon: 'checkbox-circle', color: 'var(--status-success)', labelKey: 'chat.workStatus.subagent.done' };
  return { icon: 'time', color: undefined, labelKey: null };
};

type IdentityFallback = { agent?: string; providerID?: string; modelID?: string; variant?: string };

const readLastAssistantIdentity = (messages: State['message'][string] | undefined): IdentityFallback | null => {
  if (!messages || messages.length === 0) return null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== 'assistant') continue;
    const providerID = message.providerID && message.modelID ? message.providerID : undefined;
    const modelID = providerID ? message.modelID : undefined;
    if (message.agent || modelID) return { agent: message.agent || undefined, providerID, modelID, variant: modelID ? message.variant || undefined : undefined };
  }
  return null;
};

export const useSubagentRows = (sessionId: string | null, directory: string | null): SubagentRow[] => {
  const { locale, t } = useI18n();
  const childStores = useChildStoreManager();
  const providers = useConfigStore((state) => state.providers);
  const projects = useProjectsStore((state) => state.projects);
  const worktrees = useSessionUIStore((state) => state.availableWorktreesByProject);
  const statuses = useAllSessionStatuses();
  const workflowRuns = useSessionWorkflowRuns(sessionId);
  const workflowAgentIds = React.useMemo(
    () => new Set(workflowRuns.flatMap((run) => run.agents.flatMap((agent) => (agent.sessionId ? [agent.sessionId] : [])))),
    [workflowRuns],
  );
  const sessions = useSessionsWithListedChildren(sessionId);
  const children = React.useMemo(
    () => (sessionId ? sessions.filter((candidate) => (
      candidate.parentID === sessionId && !workflowAgentIds.has(candidate.id) && !isWorkflowAgentSession(candidate)
    )) : []),
    [sessions, sessionId, workflowAgentIds],
  );

  const { perChildCost } = useSubagentCostRollup(sessionId);

  const permissions = useDirectorySync(React.useCallback((state: State) => state.permission, []));
  const forms = useDirectorySync(React.useCallback((state: State) => state.form, []));
  const statusReady = useDirectorySync(
    React.useCallback((state: State) => state.sessionStatusReady, []),
    directory ?? undefined,
  );
  const statusInvalidated = useDirectorySync(
    React.useCallback((state: State) => state.sessionStatusInvalidated, []),
    directory ?? undefined,
  );
  const observedChildren = useGlobalSessionStatusStore(React.useCallback((state) => children
    .flatMap((child) => {
      if (state.statusById.has(child.id)) return [`${child.id}\tbusy`];
      const observed = state.observedById.get(child.id);
      return observed ? [`${child.id}\t${observed.outcome === 'failed' ? 'failed' : 'settled'}`] : [];
    })
    .join('\n'), [children]));
  const indexedRequests = useGlobalBlockingRequestsStore(React.useCallback((state) => children
    .flatMap((child) => {
      const pending = state.bySession.get(child.id);
      if (!pending) return [];
      return [`${child.id}\t${pending.permissions.length > 0 ? 'p' : ''}${pending.forms.length > 0 ? 'f' : ''}`];
    })
    .join('\n'), [children]));

  const childIds = React.useMemo(() => children.map((child) => child.id), [children]);
  const childrenWithBackgroundWork = useBackgroundWorkSessionIds(childIds);
  const reports = useSubagentReports(sessionId, directory, children.length > 0);
  const needsMessageFallback = React.useMemo(
    () => children.some((child) => !child.agent || !child.model),
    [children],
  );
  const messageFallbackSignature = React.useSyncExternalStore(
    React.useCallback(
      (notify: () => void) => (needsMessageFallback ? childStores.subscribeAllSelected((state) => state.message, notify) : () => undefined),
      [childStores, needsMessageFallback],
    ),
    React.useCallback(() => {
      if (!needsMessageFallback) return '';
      const lines: string[] = [];
      for (const child of children) {
        if (child.agent && child.model) continue;
        const dir = normalizePath(sessionReadDirectory(child.id, child.directory) || directory);
        const store = dir ? childStores.children.get(dir) : undefined;
        const fallback = readLastAssistantIdentity(store?.getState().message[child.id]);
        if (!fallback) continue;
        lines.push(`${child.id}\t${fallback.agent ?? ''}\t${fallback.providerID ?? ''}\t${fallback.modelID ?? ''}\t${fallback.variant ?? ''}`);
      }
      return lines.join('\n');
    }, [childStores, children, directory, needsMessageFallback]),
    () => '',
  );

  return React.useMemo(() => {
    if (children.length === 0) return [];
    const fallbackById = new Map<string, IdentityFallback>();
    if (messageFallbackSignature) {
      for (const line of messageFallbackSignature.split('\n')) {
        const [id, agent, providerID, modelID, variant] = line.split('\t');
        if (id) fallbackById.set(id, { agent: agent || undefined, providerID: providerID || undefined, modelID: modelID || undefined, variant: variant || undefined });
      }
    }
    const observedById = new Map<string, string>();
    for (const line of observedChildren.split('\n')) {
      const [id, observed] = line.split('\t');
      if (id && observed) observedById.set(id, observed);
    }
    const requestsById = new Map<string, string>();
    for (const line of indexedRequests.split('\n')) {
      const [id, kinds] = line.split('\t');
      if (id && kinds) requestsById.set(id, kinds);
    }
    const panelDirectory = normalizePath(directory);
    const panelUpstream = upstreamKeyOf(panelDirectory);
    const rows = children.map((child) => {
      const blocked = (permissions[child.id]?.length ?? 0) > 0 || Boolean(requestsById.get(child.id)?.includes('p'));
      const asked = (forms[child.id]?.length ?? 0) > 0 || Boolean(requestsById.get(child.id)?.includes('f'));
      const status = statuses[child.id]?.type;
      const observed = observedById.get(child.id);
      const ownBusy = status === 'busy' || status === 'retry' || (!status && observed === 'busy');
      const waitingOnBackground = !ownBusy && childrenWithBackgroundWork.has(child.id);
      const busy = ownBusy || waitingOnBackground;
      const failed = !busy && observed === 'failed';
      const snapshotCovers = statusReady === true && !statusInvalidated?.[child.id]
        && panelDirectory !== null && upstreamKeyOf(normalizePath(child.directory)) === panelUpstream;
      const done = !failed && !busy && (status === 'idle' || (!status && (snapshotCovers || observed === 'settled')));
      const finished = !blocked && !asked && (done || failed);
      const rank = blocked || asked ? 0 : busy ? 1 : finished ? 3 : 2;
      const fallback = fallbackById.get(child.id);
      const run = reports.get(child.id) ?? null;
      const effectiveAgent = formatSubagentAgent(child.agent || fallback?.agent || run?.agent, { locale, t });
      const effectiveProviderId = child.model?.providerID || fallback?.providerID;
      const effectiveModelId = child.model?.id || fallback?.modelID;
      const provider = providers.find((entry) => entry.id === effectiveProviderId);
      const modelName = getProviderModelDisplayName(provider, effectiveModelId) || undefined;
      const hasLevels = Boolean(effectiveModelId) && modelVariantNames(findCatalogModel(provider?.models, effectiveModelId ?? '')).length > 0;
      const effort = modelName && hasLevels ? shownEffortLabel(child.model?.id ? child.model.variant : fallback?.variant) : null;
      const row: SubagentRow = {
        child,
        blocked,
        asked,
        busy,
        waitingOnBackground,
        failed,
        done,
        finished,
        detached: !isSessionDirectoryAdmitted(resolveGlobalSessionDirectory(child), projects, worktrees),
        identity: [effectiveAgent, [modelName, effort].filter(Boolean).join(' / ')].filter(Boolean).join(' · '),
        agent: effectiveAgent,
        modelName,
        effort,
        cost: perChildCost.get(child.id) ?? 0,
        tokens: sessionTokenTotal(child),
        run,
        reportLine: run ? reportFirstLine(run.output) : null,
      };
      return { row, rank };
    });
    rows.sort((left, right) => (left.rank - right.rank)
      || ((right.row.child.time?.created ?? 0) - (left.row.child.time?.created ?? 0)));
    return rows.map(({ row }) => row);
  }, [children, childrenWithBackgroundWork, directory, forms, indexedRequests, locale, messageFallbackSignature, observedChildren, perChildCost, reports, permissions, projects, providers, statusInvalidated, statusReady, statuses, t, worktrees]);
};
