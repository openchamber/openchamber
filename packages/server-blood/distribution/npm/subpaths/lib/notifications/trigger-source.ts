import type { createTriggerSource as Factory } from '../../../contracts/lib/notifications/trigger-source.js';

export const createTriggerSource: typeof Factory = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, getSpacesHost, openRemoteFetch, nameRemoteProject, nameRemoteMachine,
}) => {
  const hostSource: ReturnType<typeof Factory>['hostSource'] = {
    buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, fetchImpl: (...args) => fetch(...args),
  };
  const unavailable = async () => { throw new Error('isolated spaces are off'); };
  return {
    hostSource,
    sourceFor(id) {
      if (!id) return hostSource;
      const remote = id.startsWith('node:');
      const transport = remote ? openRemoteFetch?.(id) : getSpacesHost?.()?.openCodeFetchFor(id);
      const source: typeof hostSource = {
        buildOpenCodeUrl: path => `http://space${path}`,
        getOpenCodeAuthHeaders: () => ({}), fetchImpl: transport ?? unavailable, isSpace: true,
      };
      if (remote && nameRemoteProject) source.projectNameOf = directory => nameRemoteProject(id, directory);
      if (remote && nameRemoteMachine) source.machineNameOf = () => nameRemoteMachine(id);
      return source;
    },
  };
};
