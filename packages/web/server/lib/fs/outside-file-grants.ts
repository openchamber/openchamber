import nodeFsPromises from 'node:fs/promises';
import nodePath from 'node:path';

import { isString } from '../shared/guards.js';

interface OutsideFileGrant {
  canonicalPath: string;
  base: string;
  scopes: Set<string>;
  expiresAt: number;
}

const OUTSIDE_FILE_GRANT_TTL_MS = 10 * 60 * 1000;

const outsideFileGrants = new Map<string, OutsideFileGrant>();

const pruneOutsideFileGrants = () => {
  const now = Date.now();
  for (const [token, grant] of outsideFileGrants.entries()) {
    if (!grant || grant.expiresAt <= now) {
      outsideFileGrants.delete(token);
    }
  }
};

export const isOutsideFileGranted = (token: string, target: string) => {
  pruneOutsideFileGrants();
  return outsideFileGrants.get(token)?.canonicalPath === nodePath.resolve(target);
};

export const mintOutsideFileGrant = async (targetPath: string, {
  scopes = ['stat', 'read', 'raw'],
  fsPromises = nodeFsPromises,
  path = nodePath,
  crypto = globalThis.crypto,
}: {
  scopes?: string[];
  fsPromises?: Pick<typeof nodeFsPromises, 'realpath' | 'stat'>;
  path?: typeof nodePath;
  crypto?: Pick<Crypto, 'randomUUID'>;
} = {}) => {
  const raw = isString(targetPath) ? targetPath.trim() : '';
  if (!raw) {
    throw new Error('Path is required');
  }
  const canonicalPath = await fsPromises.realpath(raw);
  const stats = await fsPromises.stat(canonicalPath);
  if (!stats.isFile()) {
    throw new Error('Outside file grants require a file path');
  }
  pruneOutsideFileGrants();
  const token = crypto.randomUUID();
  const normalizedScopes = new Set(
    (Array.isArray(scopes) ? scopes : [])
      .filter((scope) => isString(scope) && scope.trim())
      .map((scope) => scope.trim())
  );
  if (normalizedScopes.size === 0) {
    normalizedScopes.add('read');
  }
  const grant = {
    canonicalPath,
    base: path.dirname(canonicalPath),
    scopes: normalizedScopes,
    expiresAt: Date.now() + OUTSIDE_FILE_GRANT_TTL_MS,
  };
  outsideFileGrants.set(token, grant);
  return {
    path: canonicalPath,
    outsideFileGrant: token,
    expiresAt: grant.expiresAt,
  };
};
