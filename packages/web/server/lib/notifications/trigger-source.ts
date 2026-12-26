import type { SessionActivityOptions, SessionReadFetch } from '../opencode/session-activity.js';

type TriggerSource = Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'knownWalkLink'> & {
  fetchImpl: SessionReadFetch;
  isSpace?: boolean;
  projectNameOf?: (directory: string) => Promise<string>;
  machineNameOf?: () => Promise<string>;
};

export interface TriggerSourceDependencies extends Pick<TriggerSource, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'knownWalkLink'> {
  getSpacesHost?: () => {
    openCodeFetchFor: (spaceId: string) => TriggerSource['fetchImpl'];
    index: { claimedBy: (sessionId: string) => string | null };
  } | null;
  openRemoteFetch?: ((remoteKey: string) => TriggerSource['fetchImpl'] | null) | null;
  nameRemoteProject?: ((remoteKey: string, directory: string) => Promise<string>) | null;
  nameRemoteMachine?: ((remoteKey: string) => Promise<string>) | null;
}

export const createTriggerSource = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, getSpacesHost = () => null, openRemoteFetch = null, nameRemoteProject = null, nameRemoteMachine = null,
}: TriggerSourceDependencies) => {
  const hostSource: TriggerSource = { buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, fetchImpl: (...args) => fetch(...args) };
  const unreachableSpaceFetch = async () => { throw new Error('isolated spaces are off'); };
  const sourceFor = (spaceId: string | null): TriggerSource => {
    if (!spaceId) return hostSource;
    const isMachine = spaceId.startsWith('node:');
    return {
      buildOpenCodeUrl: (fetchPath) => `http://space${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: (isMachine ? openRemoteFetch?.(spaceId) : getSpacesHost()?.openCodeFetchFor(spaceId)) ?? unreachableSpaceFetch,
      isSpace: true,
      ...(isMachine && nameRemoteProject && { projectNameOf: (directory: string) => nameRemoteProject(spaceId, directory) }),
      ...(isMachine && nameRemoteMachine && { machineNameOf: () => nameRemoteMachine(spaceId) }),
    };
  };
  return { hostSource, sourceFor };
};
