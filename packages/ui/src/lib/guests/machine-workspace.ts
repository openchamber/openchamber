import type { GuestSessionRecord, GuestWorkspaceQuery, GuestWorkspaceSnapshot, GuestWorktree } from '@openchamber/sdk';

import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { isNodeUnreachable, machineProjectOfSession, useNodesStore } from '@/lib/locations/nodes-store';
import { machineSessionEvidenceOf } from '@/lib/locations/useMachineSessionEvidence';
import { normalizePath } from '@/lib/pathNormalization';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { checkoutHoldsDirectory } from '@/lib/worktrees/worktreePaths';

import { projectSession } from './workspace.ts';

type MachineProject = { id: string; name: string; directory: string; worktrees: ReadonlyMap<string, GuestWorktree> };

const projectsOf = (nodeId: string): MachineProject[] => (useNodesStore.getState().nodes.get(nodeId)?.projects ?? []).map((project) => ({
  id: project.projectId ?? project.path,
  name: project.name || project.path.split('/').pop() || project.path,
  directory: project.directory,
  worktrees: new Map((project.worktreeDetails ?? []).map((worktree) => {
    const directory = machinePathOf(worktree.directory);
    return [worktree.directory, { directory, name: worktree.title ?? directory.split('/').pop() ?? directory, branch: worktree.branch ?? '', status: 'ready' }] as const;
  })),
}));

export const machineSessionOf = (nodeId: string, sessionId: string | null): Session | null => {
  const session = sessionId ? useGlobalSessionsStore.getState().entityById.get(sessionId) : undefined;
  return session && nodeIdOfLocation(session.directory) === nodeId ? session : null;
};

const recordOf = (nodeId: string, session: Session, project: MachineProject, guestId: string): GuestSessionRecord => {
  const { inWork: _inWork, unread: _unread, ...record } = projectSession(session, project.id, guestId, project.worktrees, nodeId);
  return {
    ...record,
    directory: machinePathOf(session.directory),
    parentId: machineSessionOf(nodeId, record.parentId) ? record.parentId : null,
    worktree: record.worktree ? { ...record.worktree, directory: machinePathOf(record.worktree.directory) } : null,
  };
};

export const readMachineWorkspace = (nodeId: string, guestId: string, query: GuestWorkspaceQuery): GuestWorkspaceSnapshot => {
  const mark = useNodesStore.getState().nodes.get(nodeId) ?? null;
  const reach = !mark || isNodeUnreachable(mark) ? 'error' : mark.reach === 'online' ? 'ready' : 'loading';
  const projects = projectsOf(nodeId);
  if (query.kind === 'projects') {
    return { kind: 'projects', state: reach, projects: projects.map(({ id, name, directory }) => ({ id, name, directory: machinePathOf(directory) })) };
  }
  if (query.kind === 'workstreams') {
    return { kind: 'workstreams', state: 'ready', workstreams: useSessionDisplayStore.getState().workstreams.map(({ id, name }) => ({ id, name })) };
  }
  const project = projects.find((entry) => entry.id === query.projectId);
  if (query.kind === 'worktrees') return { ...query, state: project ? reach : 'error', worktrees: project ? [...project.worktrees.values()] : [] };
  if (!project) return { ...query, state: 'error', coverage: [], sessions: [] };
  const roots = [project.directory, ...project.worktrees.keys()];
  const { activeSessions, archivedSessions, status } = useGlobalSessionsStore.getState();
  const sessions = machineSessionEvidenceOf(activeSessions, archivedSessions);
  const projectDirectory = normalizePath(project.directory);
  const state = reach === 'ready' && status !== 'ready' ? status === 'error' ? 'error' : 'loading' : reach;
  return {
    ...query,
    state,
    coverage: roots.map((directory) => ({ directory: machinePathOf(directory), state })),
    sessions: sessions
      .filter((session) => nodeIdOfLocation(session.directory) === nodeId
        && (roots.some((root) => checkoutHoldsDirectory(root, session.directory))
          || normalizePath(machineProjectOfSession(mark, session, sessions)?.directory) === projectDirectory))
      .map((session) => recordOf(nodeId, session, project, guestId)),
  };
};

export const observeMachineWorkspace = (nodeId: string, guestId: string, query: GuestWorkspaceQuery, listener: (snapshot: GuestWorkspaceSnapshot) => void): (() => void) => {
  let sent = '';
  let queued = false;
  let disposed = false;
  const send = () => {
    queued = false;
    if (disposed) return;
    const snapshot = readMachineWorkspace(nodeId, guestId, query);
    const next = JSON.stringify(snapshot);
    if (next === sent) return;
    sent = next;
    listener(snapshot);
  };
  const update = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(send);
  };
  send();
  const stops = [
    useNodesStore.subscribe(update),
    useGlobalSessionsStore.subscribe(update),
    useGlobalSessionStatusStore.subscribe(update),
    useSessionDisplayStore.subscribe((state, previous) => { if (state.workstreams !== previous.workstreams) update(); }),
  ];
  return () => {
    disposed = true;
    for (const stop of stops) stop();
  };
};
