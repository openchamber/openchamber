import { createHash } from 'node:crypto';
import { binding } from '../../../native.js';
import type { Cooldown, startCooldown as Start } from '../../../../contracts/lib/quota/utils/cooldown.js';

const entries = new Map<string, Cooldown>();
const key = (provider: string, token: string) => `${provider}:${createHash('sha256').update(token).digest('hex')}`;
const start = binding<(map: typeof entries, id: string, header: string | null, options: Parameters<typeof Start>[3], now: number) => Cooldown>('quota.cooldown');
const active = binding<(map: typeof entries, id: string, now: number) => Cooldown | null>('quota.active');
const clear = binding<(map: typeof entries, provider: string) => void>('quota.clear');
export const startCooldown: typeof Start = (provider, token, response, options, now = Date.now()) =>
  start(entries, key(provider, token), response.headers.get('retry-after'), options, now);
export const activeCooldown = (provider: string, token: string, now = Date.now()) => active(entries, key(provider, token), now);
export const clearCooldowns = (provider: string) => clear(entries, provider);
