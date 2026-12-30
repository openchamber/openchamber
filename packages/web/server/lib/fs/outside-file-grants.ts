import nodeFsPromises from 'node:fs/promises';
import nodePath from 'node:path';

const OUTSIDE_FILE_GRANT_TTL_MS = 10 * 60 * 1000;

const outsideFileGrants = new Map<string, { canonicalPath: string; expiresAt: number }>();

const pruneOutsideFileGrants = () => {
  const now = Date.now();
  for (const [token, grant] of outsideFileGrants) {
    if (grant.expiresAt <= now) outsideFileGrants.delete(token);
  }
};

export const isOutsideFileGranted = (token: string, target: string) => {
  pruneOutsideFileGrants();
  return outsideFileGrants.get(token)?.canonicalPath === nodePath.resolve(target);
};

export const mintOutsideFileGrant = async (targetPath: string, {
  fsPromises = nodeFsPromises,
  crypto = globalThis.crypto,
}: {
  fsPromises?: Pick<typeof nodeFsPromises, 'realpath' | 'stat'>;
  crypto?: Pick<Crypto, 'randomUUID'>;
} = {}) => {
  const raw = targetPath.trim();
  if (!raw) {
    throw new Error('Path is required');
  }
  const canonicalPath = await fsPromises.realpath(raw);
  const stats = await fsPromises.stat(canonicalPath);
  if (!stats.isFile()) {
    throw new Error('Outside file grants require a file path');
  }
  pruneOutsideFileGrants();
  const outsideFileGrant = crypto.randomUUID();
  const expiresAt = Date.now() + OUTSIDE_FILE_GRANT_TTL_MS;
  outsideFileGrants.set(outsideFileGrant, { canonicalPath, expiresAt });
  return { path: canonicalPath, outsideFileGrant, expiresAt };
};
