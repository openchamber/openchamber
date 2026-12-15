import React from 'react';
import { SessionActivityIndicator } from '@/components/session/SessionActivityIndicator';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import { useBackgroundImagesStore } from '@/sync/background-images';
import { usePrWatchStore } from '@/sync/pr-watch';
import { useExtensionWaitsStore } from '@/sync/extension-waits';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { resolveSessionTurnActivity, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import type { LeadDirection } from './useOverview';

type Agent = LeadDirection['sessions'][number];

function LocalWait({ sessionId, wait }: { sessionId: string; wait: NonNullable<Agent['wait']> }) {
  const { since, children } = wait;
  const ids = React.useMemo(() => new Set([sessionId, ...children]), [sessionId, children]);
  const blocked = useGlobalBlockingRequestsStore((state) => state.bySession.has(sessionId));
  const status = useGlobalSessionStatusStore(({ activeSessionIds }) => {
    if (activeSessionIds.has(sessionId)) return 'running';
    return children.some((id) => activeSessionIds.has(id)) ? 'subagent' : null;
  });
  const workflow = useWorkflowRunsStore(({ bySession }) => {
    for (const id of ids) if (bySession[id]?.runs.some((run) => run.state === 'running' && run.createdAt >= since)) return true;
    return false;
  });
  const hasJob = ({ byId }: { byId: ReadonlyMap<string, { sessionID: string; startedAt: number }> }) => {
    for (const job of byId.values()) if (ids.has(job.sessionID) && job.startedAt >= since) return true;
    return false;
  };
  const hasWait = ({ bySession }: { bySession: ReadonlyMap<string, readonly { startedAt: number }[]> }) => {
    for (const id of ids) if (bySession.get(id)?.some((entry) => entry.startedAt >= since)) return true;
    return false;
  };
  const shell = useBackgroundShellsStore(hasJob);
  const image = useBackgroundImagesStore(hasJob);
  const pr = usePrWatchStore(hasWait);
  const extension = useExtensionWaitsStore(hasWait);
  const state = resolveSessionTurnActivity(status, workflow, shell, pr, image, extension);
  return !blocked && state && state !== 'running' ? <SessionActivityIndicator state={state} tooltip /> : null;
}

export function LeadAgentWait({ agent }: { agent: Agent }) {
  if (agent.machineId) return agent.remoteWait ? <SessionActivityIndicator state={agent.remoteWait} tooltip /> : null;
  return agent.wait ? <LocalWait sessionId={agent.sessionId} wait={agent.wait} /> : null;
}
