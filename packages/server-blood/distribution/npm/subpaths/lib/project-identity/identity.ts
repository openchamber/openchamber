import { createHash } from 'node:crypto';

export const isGitIdentityId = (id: string) => /^git_[0-9a-f]{32}$/.test(id);
export function gitIdentityIdOf(remoteUrl: string, subpath: string) {
  const bytes = JSON.stringify([remoteUrl, subpath]);
  return `git_${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}`;
}

export function identityRemoteNameOf(names: string[]) {
  for (const preferred of ['origin', 'upstream']) if (names.includes(preferred)) return preferred;
  return [...names].sort()[0] ?? null;
}
