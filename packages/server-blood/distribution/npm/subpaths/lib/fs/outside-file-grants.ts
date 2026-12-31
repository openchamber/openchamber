import files from 'node:fs/promises';
import { resolve } from 'node:path';
import { prune } from '../../fs-boundary.js';
import type * as contract from '../../../contracts/lib/fs/outside-file-grants.js';

const grants = new Map<string, { path: string; expiresAt: number }>();
export function isOutsideFileGranted(token: string, target: string) {
  prune(grants, Date.now(), 0);
  return grants.get(token)?.path === resolve(target);
}
export const mintOutsideFileGrant: typeof contract.mintOutsideFileGrant = async (target, {
  fsPromises = files, crypto = globalThis.crypto,
} = {}) => {
  if (!target.trim()) throw new Error('Path is required');
  const path = await fsPromises.realpath(target.trim());
  if (!(await fsPromises.stat(path)).isFile()) throw new Error('Outside file grants require a file path');
  const ttl = prune(grants, Date.now(), 0);
  const outsideFileGrant = crypto.randomUUID();
  const expiresAt = Date.now() + ttl;
  grants.set(outsideFileGrant, { path, expiresAt });
  return { path, outsideFileGrant, expiresAt };
};
