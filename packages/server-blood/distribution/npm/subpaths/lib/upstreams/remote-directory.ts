import { posix } from 'node:path';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/upstreams/remote-directory.js';
export type { RemoteDirectoryKind } from '../../../contracts/lib/upstreams/remote-directory.js';

export const isUnderDirectory = binding<typeof API.isUnderDirectory>('frame.inside');
export const remoteDirectoryKind = binding<typeof API.remoteDirectoryKind>('frame.directoryKind');
export const normalizeRemoteDirectory: typeof API.normalizeRemoteDirectory = value => {
  if (Array.isArray(value) || !value.trim()) return null;
  const normalized = posix.normalize(value.trim().replaceAll('\\', '/'));
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
};
export const isSpaceDirectory: typeof API.isSpaceDirectory = value => {
  const directory = normalizeRemoteDirectory(value);
  return directory !== null && isUnderDirectory(directory, '/spaces');
};
export const spaceIdOfSpaceDirectory: typeof API.spaceIdOfSpaceDirectory = value => {
  const directory = normalizeRemoteDirectory(value);
  if (directory === null) throw new TypeError("Cannot read properties of null (reading 'slice')");
  return directory.slice('/spaces/'.length).split('/')[0] ?? '';
};
