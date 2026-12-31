import { randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
export type * from '../../../contracts/lib/source-control/oauth-flow-registry.js';
type Factory = typeof import('../../../contracts/lib/source-control/oauth-flow-registry.js').createOAuthFlowRegistry;
type Registry = ReturnType<Factory>;
const next = binding<<K extends 'register' | 'acquire' | 'release' | 'init'>(operation: K, entries: Map<string, unknown>, input: unknown,
  now: () => number, maxEntries?: number, maxTtl?: number, defaultTtl?: number, generate?: () => string) =>
  K extends keyof Registry ? ReturnType<Registry[K]> : void>('forges.oauth');
const generate = () => `oauth_${randomBytes(32).toString('base64url')}`;
export const createOAuthFlowRegistry: Factory = ({
  now = Date.now, maxEntries = 256, maxTtlMs = 900000, defaultTtlMs = 600000,
} = {}) => {
  const entries = new Map<string, unknown>();
  next('init', entries, undefined, now, maxEntries, maxTtlMs, defaultTtlMs);
  return {
    register: input => next('register', entries, input, now, maxEntries, maxTtlMs, defaultTtlMs, generate),
    acquire: (identity = {}) => next('acquire', entries, identity, now),
    release: id => next('release', entries, id, now),
    consume: id => entries.delete(id),
  };
};
