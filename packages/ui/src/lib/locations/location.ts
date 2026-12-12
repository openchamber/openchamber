import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { spaceDirectoryHeaders, spaceIdOfDirectory, spaceRootDirectory } from '@/lib/spaces/space-route';
import { isVSCodeBootstrapPresent } from '@/lib/vscodeBootstrap';
import { projectPathFromId } from '@/lib/projectId';

export type WorkLocation =
  | { kind: 'local'; directory: string; path: string }
  | { kind: 'space'; directory: string; path: string; spaceId: string }
  | { kind: 'node'; directory: string; path: string; nodeId: string };

export type UpstreamKey = 'host' | `space:${string}` | `node:${string}`;

const NODE_DIRECTORY = /^\/nodes\/([0-9a-f]{12})(?:(\/.*)|@settings)?$/;
const UPSTREAM_KEY = /^(?:host|(?:space|node):[0-9a-f]{12})$/;

export const isUpstreamKey = (value: string): value is UpstreamKey => UPSTREAM_KEY.test(value);
const DRIVE_PATH = /^\/[A-Za-z]:(?:\/|$)/;

const machinePathOfRest = (rest: string | undefined): string => {
  if (!rest) return '/';
  return DRIVE_PATH.test(rest) ? rest.slice(1) : rest;
};

export const locationOf = (directory: string | null | undefined): WorkLocation => {
  const value = directory ?? '';
  const spaceId = spaceIdOfDirectory(value);
  if (spaceId !== null) return { kind: 'space', directory: value, path: value, spaceId };
  const node = NODE_DIRECTORY.exec(value);
  if (node) return { kind: 'node', directory: value, path: machinePathOfRest(node[2]), nodeId: node[1] };
  return { kind: 'local', directory: value, path: value };
};

const nodeRootDirectory = (nodeId: string): string => `/nodes/${nodeId}`;

export const nodeDirectoryKey = (nodeId: string, machinePath: string): string => {
  const path = machinePath.replace(/\\/g, '/');
  return `${nodeRootDirectory(nodeId)}${path.startsWith('/') ? path : `/${path}`}`;
};

export const directoryKeyOn = (location: WorkLocation, machinePath: string): string =>
  location.kind === 'node' ? nodeDirectoryKey(location.nodeId, machinePath) : machinePath;

export const machineProjectOf = (projectId: string, directory: string | null): { id: string; path: string } | null => {
  const path = projectPathFromId(projectId);
  const nodeId = nodeIdOfLocation(path);
  return nodeId !== null && nodeId === nodeIdOfLocation(directory) ? { id: projectId, path } : null;
};

export const machinePathOf = (directory: string): string => locationOf(directory).path;

export const nodeIdOfLocation = (directory: string | null | undefined): string | null => {
  const location = locationOf(directory);
  return location.kind === 'node' ? location.nodeId : null;
};

const upstreamKeyOfLocation = (location: WorkLocation): UpstreamKey => {
  switch (location.kind) {
    case 'local': return 'host';
    case 'space': return `space:${location.spaceId}`;
    case 'node': return `node:${location.nodeId}`;
  }
};

export const upstreamKeyOf = (directory: string | null | undefined): UpstreamKey => upstreamKeyOfLocation(locationOf(directory));

export const upstreamRootDirectory = (key: UpstreamKey): string | null => {
  if (key === 'host') return null;
  return key.startsWith('space:') ? spaceRootDirectory(key.slice('space:'.length)) : nodeRootDirectory(key.slice('node:'.length));
};

export const isSameUpstream = (a: string | null | undefined, b: string | null | undefined): boolean => upstreamKeyOf(a) === upstreamKeyOf(b);

const routedPath = (directory: string) => {
  const folders: string[] = [];
  for (const folder of directory.trim().replace(/\\/g, '/').split('/')) {
    if (folder === '..') folders.pop();
    else if (folder !== '' && folder !== '.') folders.push(folder);
  }
  return `/${folders.join('/')}`;
};

const decodedOnce = (directory: string) => {
  try {
    return decodeURIComponent(directory);
  } catch {
    return directory;
  }
};

export const routesToUpstream = (directory: string, key: UpstreamKey): boolean =>
  upstreamKeyOf(directory) === key
  && upstreamKeyOf(routedPath(directory)) === key
  && upstreamKeyOf(routedPath(decodedOnce(directory))) === key;

export const spaceIdOfLocation = (directory: string | null | undefined): string | null => {
  const location = locationOf(directory);
  return location.kind === 'space' ? location.spaceId : null;
};

const isVSCodeRuntime = (): boolean => isVSCodeBootstrapPresent() || getRegisteredRuntimeAPIs()?.runtime?.isVSCode === true;

export const remoteDirectoryHeaders = (directory: string | null | undefined): Record<string, string> | null => {
  const location = locationOf(directory);
  if (location.kind === 'space') return spaceDirectoryHeaders(directory);
  if (location.kind === 'local' || isVSCodeRuntime()) return null;
  return { 'x-opencode-directory': encodeURIComponent(location.directory), 'x-opencode-directory-encoding': 'uri' };
};
