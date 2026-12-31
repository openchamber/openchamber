import { isIP } from 'node:net';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/env-config.js';
export type * from '../../../contracts/lib/opencode/env-config.js';

const label = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/;
export const isValidOpenCodeHostname: typeof API.isValidOpenCodeHostname = (value): value is string => {
  if (typeof value !== 'string') return false;
  const host = value.trim();
  if (!host || host.length > 253) return false;
  if (host.startsWith('[') && host.endsWith(']')) return isIP(host.slice(1, -1)) === 6;
  return isIP(host) !== 0 || (!/^\d+(?:\.\d+)*$/.test(host) && host.split('.').every(part => label.test(part)));
};
const explicitPort = (raw: string) => /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?(?:\[[^\]]*\]|[^/?#:]*):(\d+)(?:[/?#]|$)/i.exec(raw)?.[1];
const config = binding<(env: unknown, logger: Pick<Console, 'warn' | 'error'>, validate: typeof isValidOpenCodeHostname,
  parsePort: typeof explicitPort) => ReturnType<typeof API.resolveOpenCodeEnvConfig>>('core.envConfig');
const timeout = binding<(raw: unknown, logger?: Pick<Console, 'warn'> | null) => number>('core.proxyTimeout');
export const resolveOpenCodeEnvConfig: typeof API.resolveOpenCodeEnvConfig = (options = {}) =>
  config(options.env, options.logger ?? console, isValidOpenCodeHostname, explicitPort);
export const resolveProxyRequestTimeoutMs: typeof API.resolveProxyRequestTimeoutMs = (env = {}, logger) =>
  timeout(env.OPENCHAMBER_PROXY_TIMEOUT_MS, logger);
