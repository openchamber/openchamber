import React from 'react';
import { useLeadVisible } from '@/hooks/useLeadOverview';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import { useBackgroundImagesStore } from '@/sync/background-images';
import { usePrWatchStore } from '@/sync/pr-watch';
import { useExtensionWaitsStore } from '@/sync/extension-waits';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { resolveSessionTurnActivity, useGlobalSessionStatusStore } from '@/sync/global-session-status';
import type { LeadDirection } from '@/components/chat/column/useOverview';

type Agent = LeadDirection['sessions'][number];
type Activity = ReturnType<typeof resolveSessionTurnActivity>;
const stores = [useGlobalBlockingRequestsStore, useGlobalSessionStatusStore, useWorkflowRunsStore,
  useBackgroundShellsStore, useBackgroundImagesStore, usePrWatchStore, useExtensionWaitsStore];

function jobs(byId: ReadonlyMap<string, { sessionID: string; startedAt: number }>) {
  const latest = new Map<string, number>();
  for (const job of byId.values()) latest.set(job.sessionID, Math.max(latest.get(job.sessionID) ?? -Infinity, job.startedAt));
  return latest;
}

function observe(agents: Agent[]) {
  const local = agents.flatMap(({ sessionId, active, machineId, wait }, index) =>
    !active && !machineId && wait ? [{ index, sessionId, since: wait.since, ids: [sessionId, ...wait.children] }] : []);
  let snapshot: Activity[] = agents.map(agent => agent.machineId ? agent.remoteWait ?? null : null);
  let dirty = true;
  const subscribe = (notify: () => void) => {
    if (!local.length) return () => {};
    const stop = stores.map(store => store.subscribe(() => { dirty = true; notify(); }));
    dirty = true;
    return () => stop.forEach(unsubscribe => unsubscribe());
  };
  const read = () => {
    if (!dirty || !local.length) return snapshot;
    dirty = false;
    const blocked = useGlobalBlockingRequestsStore.getState().bySession;
    const active = useGlobalSessionStatusStore.getState().activeSessionIds;
    const workflows = useWorkflowRunsStore.getState().bySession;
    const shell = jobs(useBackgroundShellsStore.getState().byId);
    const image = jobs(useBackgroundImagesStore.getState().byId);
    const pr = usePrWatchStore.getState().bySession;
    const extension = useExtensionWaitsStore.getState().bySession;
    const next = snapshot.slice();
    for (const { index, sessionId, ids, since } of local) {
      next[index] = blocked.has(sessionId) || active.has(sessionId) ? null : resolveSessionTurnActivity(
        ids.some(id => active.has(id)) ? 'subagent' : null,
        ids.some(id => workflows[id]?.runs.some(run => run.state === 'running' && run.createdAt >= since)),
        ids.some(id => (shell.get(id) ?? -Infinity) >= since),
        ids.some(id => pr.get(id)?.some(job => job.startedAt >= since)),
        ids.some(id => (image.get(id) ?? -Infinity) >= since),
        ids.some(id => extension.get(id)?.some(job => job.startedAt >= since)),
      );
    }
    if (next.some((state, index) => snapshot[index] !== state)) snapshot = next;
    return snapshot;
  };
  return { read, subscribe };
}

const empty: Agent[] = [];
export function useAgentWaits(agents: Agent[] = empty) {
  const visible = useLeadVisible();
  const observer = React.useMemo(() => observe(visible ? agents : empty), [agents, visible]);
  return React.useSyncExternalStore(observer.subscribe, observer.read, observer.read);
}

