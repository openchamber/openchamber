import crypto from 'node:crypto';

const GIT_IDENTITY_PREFIX = 'git_';

export type ProjectIdentity =
  | {
    kind: 'git';
    id: string;
    remote: { name: string; url: string };
    subpath: string;
    upstream?: string | undefined;
  }
  | {
    kind: 'path';
    id: string;
  };

export const isGitIdentityId = (value: string) => /^git_[0-9a-f]{32}$/.test(value);

export const gitIdentityIdOf = (remoteUrl: string, subpath: string) => (
  `${GIT_IDENTITY_PREFIX}${crypto.createHash('sha256').update(JSON.stringify([remoteUrl, subpath]), 'utf8').digest('hex').slice(0, 32)}`
);

export const identityRemoteNameOf = (names: string[]) => {
  if (names.includes('origin')) return 'origin';
  if (names.includes('upstream')) return 'upstream';
  return [...names].sort()[0] ?? null;
};
