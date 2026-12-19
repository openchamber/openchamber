import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { spaceDirectoryHeaders } from '@/lib/spaces/space-route';
import { isVSCodeBootstrapPresent } from '@/lib/vscodeBootstrap';
import { locationOf } from './directoryKey';

export { locationOf, nodeDirectoryKey, directoryKeyOn, machineProjectOf, machinePathOf, nodeIdOfLocation, upstreamKeyOf, upstreamRootDirectory, isSameUpstream, routesToUpstream, spaceIdOfLocation, isUpstreamKey, type WorkLocation, type UpstreamKey } from './directoryKey';

const isVSCodeRuntime = (): boolean => isVSCodeBootstrapPresent() || getRegisteredRuntimeAPIs()?.runtime?.isVSCode === true;

export const remoteDirectoryHeaders = (directory: string | null | undefined): Record<string, string> | null => {
  const location = locationOf(directory);
  if (location.kind === 'space') return spaceDirectoryHeaders(directory);
  if (location.kind === 'local' || isVSCodeRuntime()) return null;
  return { 'x-opencode-directory': encodeURIComponent(location.directory), 'x-opencode-directory-encoding': 'uri' };
};
