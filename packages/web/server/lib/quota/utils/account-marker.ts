import { createHmac, randomBytes } from 'crypto';

const processKey = randomBytes(32);

const markerOf = (provider: string, identity: string[]) =>
  createHmac('sha256', processKey).update([provider, ...identity].join('\0')).digest('hex').slice(0, 32);

export const claudeAccountMarkerOf = (credential: { accessToken: string; refreshToken: string | null }) =>
  markerOf('claude', [credential.accessToken, credential.refreshToken ?? '']);

export const codexAccountMarkerOf = (credential: { accessToken: unknown; accountId?: unknown }) =>
  markerOf('codex', [`${credential.accessToken}`, credential.accountId ? `${credential.accountId}` : '']);
