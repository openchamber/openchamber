import React from 'react';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { fetchMachineProjectPlanSessions, resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { runBackgroundNetworkTask } from '@/lib/background-network';
import { observeProjectContext } from '@/lib/projectContextSync';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

type MachinePlanSnapshot = {
  nodeId: string;
  sessionIds: ReadonlySet<string>;
};

type MachinePlanEntry = MachinePlanSnapshot & { server: string; path: string };

const EMPTY_MACHINE_PLANS: ReadonlyMap<string, MachinePlanSnapshot> = new Map();

export const useSidebarPlanKnownProjects = (projects: readonly ProjectRef[]): ReadonlySet<string> => {
  const enabled = projects.length > 0;
  const entries = useProjectContextStore((state) => (enabled ? state.entries : null));
  return React.useMemo(() => new Set(projects.filter((project) => entries?.[resolveProjectContextId(project)]?.plansLoaded).map((project) => project.id)), [entries, projects]);
};

export const useSidebarMachinePlans = (projects: readonly ProjectRef[]): ReadonlyMap<string, MachinePlanSnapshot> => {
  const runtime = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const targets = React.useMemo(() => Array.from(new Map(projects.flatMap((project) => {
    const nodeId = nodeIdOfLocation(project.path);
    return nodeId ? [[project.id, { project, nodeId }] as const] : [];
  })).values()), [projects]);
  const online = useNodesStore((state) => targets.map(({ nodeId }) => {
    const node = state.nodes.get(nodeId);
    return node?.reach === 'online' ? node.serverId ?? nodeId : '';
  }).join('\n'));
  const marks = React.useMemo(() => online.split('\n'), [online]);
  const [snapshot, setSnapshot] = React.useState<{ runtime: string; plans: ReadonlyMap<string, MachinePlanEntry> }>();

  React.useEffect(() => {
    if (!targets.length) return;
    const abort = new AbortController();
    setSnapshot((previous) => {
      if (previous?.runtime !== runtime) return previous;
      const plans = new Map(targets.flatMap(({ project }, index) => {
        const entry = previous.plans.get(project.id);
        return entry && entry.server === marks[index] && entry.path === project.path ? [[project.id, entry] as const] : [];
      }));
      return plans.size === previous.plans.size ? previous : { runtime, plans };
    });
    const observers = targets.flatMap(({ project, nodeId }, index) => {
      const server = marks[index];
      if (!server) return [];
      const stop = observeProjectContext(project, async () => {
        const sessionIds = await runBackgroundNetworkTask(() => abort.signal.aborted
          ? Promise.resolve(undefined)
          : fetchMachineProjectPlanSessions(project, AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]))).catch(() => undefined);
        if (abort.signal.aborted || getRuntimeKey() !== runtime) return;
        setSnapshot((previous) => {
          const plans = new Map(previous?.runtime === runtime ? previous.plans : []);
          if (sessionIds) plans.set(project.id, { nodeId, server, path: project.path, sessionIds });
          else plans.delete(project.id);
          return { runtime, plans };
        });
      }, { machine: true });
      return [stop];
    });
    return () => {
      abort.abort();
      observers.forEach((stop) => stop());
    };
  }, [marks, runtime, targets]);

  return React.useMemo(() => {
    if (snapshot?.runtime !== runtime) return EMPTY_MACHINE_PLANS;
    return new Map(targets.flatMap(({ project }, index) => {
      const entry = snapshot.plans.get(project.id);
      return entry && entry.server === marks[index] && entry.path === project.path ? [[project.id, entry] as const] : [];
    }));
  }, [marks, runtime, snapshot, targets]);
};
