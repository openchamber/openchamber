import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { GuestMessage, HostResultPayload } from './contract.ts';
import { isGuestProjectIcon } from './project-icon.ts';
import type { GuestProjectIcon, GuestProjectsSnapshot, GuestSessionsSnapshot, GuestWorkspaceQuery, GuestWorkspaceSnapshot, GuestWorkstreamsSnapshot, GuestWorktreesSnapshot } from './workspace.ts';

type GuestCallMessage = Extract<GuestMessage, { id: string }>;

export type GuestWorkspaceClient = {
  listProjects: () => Promise<GuestProjectsSnapshot>;
  listWorkstreams: () => Promise<GuestWorkstreamsSnapshot>;
  getProjectIcon: (projectId: string) => Promise<GuestProjectIcon>;
  listWorktrees: (projectId: string) => Promise<GuestWorktreesSnapshot>;
  listSessions: (projectId: string) => Promise<GuestSessionsSnapshot>;
};

export const guestWorkspaceCalls = (
  send: (message: GuestCallMessage) => Promise<HostResultPayload | undefined>,
  nextId: () => string,
  requireIdentity: (value: string) => void,
  refuse: (message: string) => Promise<never>,
): GuestWorkspaceClient => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;
  const readWorkspace = async (query: GuestWorkspaceQuery): Promise<GuestWorkspaceSnapshot> => {
    if (query.kind === 'worktrees' || query.kind === 'sessions') requireIdentity(query.projectId);
    const result = await send({ ...envelope, type: 'workspace-read', id: nextId(), payload: query });
    if (!result || !('kind' in result) || !('state' in result) || result.kind !== query.kind) return refuse('Host did not return workspace data.');
    return result;
  };
  return {
    listProjects: async () => {
      const result = await readWorkspace({ kind: 'projects' });
      if (result.kind !== 'projects') return refuse('Expected projects.');
      return result;
    },
    listWorkstreams: async () => {
      const result = await readWorkspace({ kind: 'workstreams' });
      if (result.kind !== 'workstreams') return refuse('Expected workstreams.');
      return result;
    },
    getProjectIcon: async (projectId) => {
      requireIdentity(projectId);
      const result = await send({ ...envelope, type: 'project-icon', id: nextId(), payload: { projectId } });
      if (!isGuestProjectIcon(result)) return refuse('Host did not return a project icon.');
      return result;
    },
    listWorktrees: async (projectId) => {
      const result = await readWorkspace({ kind: 'worktrees', projectId });
      if (result.kind !== 'worktrees') return refuse('Expected worktrees.');
      return result;
    },
    listSessions: async (projectId) => {
      const result = await readWorkspace({ kind: 'sessions', projectId });
      if (result.kind !== 'sessions') return refuse('Expected sessions.');
      return result;
    },
  };
};
