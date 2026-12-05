import { spaceDirectoryHeaders, spaceIdOfDirectory } from '@/lib/spaces/space-route';

export type WorkLocation =
  | { kind: 'local'; directory: string; path: string }
  | { kind: 'space'; directory: string; path: string; spaceId: string }
  | { kind: 'node'; directory: string; path: string; nodeId: string };

export type UpstreamKey = 'host' | `space:${string}` | `node:${string}`;

export const locationOf = (directory: string | null | undefined): WorkLocation => {
  const value = directory ?? '';
  const spaceId = spaceIdOfDirectory(value);
  if (spaceId !== null) return { kind: 'space', directory: value, path: value, spaceId };
  return { kind: 'local', directory: value, path: value };
};

const upstreamKeyOfLocation = (location: WorkLocation): UpstreamKey => {
  switch (location.kind) {
    case 'local': return 'host';
    case 'space': return `space:${location.spaceId}`;
    case 'node': return `node:${location.nodeId}`;
  }
};

export const upstreamKeyOf = (directory: string | null | undefined): UpstreamKey => upstreamKeyOfLocation(locationOf(directory));

export const isSameUpstream = (a: string | null | undefined, b: string | null | undefined): boolean => upstreamKeyOf(a) === upstreamKeyOf(b);

export const spaceIdOfLocation = (directory: string | null | undefined): string | null => {
  const location = locationOf(directory);
  return location.kind === 'space' ? location.spaceId : null;
};

export const remoteDirectoryHeaders = (directory: string | null | undefined): Record<string, string> | null => spaceDirectoryHeaders(directory);
