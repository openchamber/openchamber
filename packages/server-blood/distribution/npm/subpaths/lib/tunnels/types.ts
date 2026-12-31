import os from 'node:os';
import path from 'node:path';
import { binding } from '../../native.js';
import type { TunnelCapabilities, TunnelStartInput, TunnelStartRequest } from '../../../contracts/lib/tunnels/types.js';

export const TUNNEL_PROVIDER_CLOUDFLARE = 'cloudflare';
export const TUNNEL_PROVIDER_NGROK = 'ngrok';
export const TUNNEL_PROVIDER_TAILSCALE = 'tailscale';
export const TUNNEL_MODE_QUICK = 'quick';
export const TUNNEL_MODE_MANAGED_REMOTE = 'managed-remote';
export const TUNNEL_MODE_MANAGED_LOCAL = 'managed-local';
export const TUNNEL_MODE_SERVE = 'serve';
export const TUNNEL_MODE_FUNNEL = 'funnel';
export const TUNNEL_INTENT_EPHEMERAL_PUBLIC = 'ephemeral-public';
export const TUNNEL_INTENT_PERSISTENT_PUBLIC = 'persistent-public';
export const TUNNEL_INTENT_PRIVATE_NETWORK = 'private-network';

export class TunnelServiceError extends Error {
  constructor(public code: string, message: string, public details: { approvalUrl?: string } | null = null) {
    super(message);
    this.name = 'TunnelServiceError';
  }
}

type Normalize = (input: string) => string;
const providerOf = binding<Normalize>('account.provider');
const modeOf = binding<Normalize>('account.mode');
const intentOf = binding<(intent: string, mode: string) => string>('account.intent');
const validate = binding<(request: TunnelStartRequest, capabilities: TunnelCapabilities, error: typeof TunnelServiceError) => void>('account.validateTunnel');
const text = (input: unknown) => typeof input === 'string' ? input.trim() : '';

export const normalizeTunnelProvider = (input: unknown) => providerOf(text(input).toLowerCase());
export const normalizeTunnelMode = (input: unknown) => modeOf(text(input).toLowerCase());
export const isSupportedTunnelMode = (mode: string) => typeof mode === 'string' && modeOf(mode) === mode;

export function isPathWithinDirectory(candidate: string, directory: string, platform = process.platform) {
  const windows = platform === 'win32';
  const api = windows ? path.win32 : path;
  const normalize = (value: string) => windows ? api.resolve(value).toLowerCase() : api.resolve(value);
  const target = normalize(candidate);
  const root = normalize(directory);
  return target === root || target.startsWith(root.endsWith(api.sep) ? root : root + api.sep);
}

export function resolveTunnelConfigPath(value: string, home = os.homedir(), platform = process.platform) {
  const api = platform === 'win32' ? path.win32 : path;
  const file = value === '~' ? home : /^~[\\/]/.test(value) ? api.join(home, value.slice(2)) : api.resolve(value);
  if (!isPathWithinDirectory(file, home, platform)) {
    throw new TunnelServiceError('validation_error', `Config path must be within the home directory (${home}). Got: ${file}`);
  }
  return file;
}

export function normalizeOptionalPath(value: unknown) {
  if (typeof value !== 'string') return value === null ? null : undefined;
  return value.trim() ? resolveTunnelConfigPath(value.trim()) : null;
}

export function normalizeTunnelStartRequest(input: TunnelStartInput) {
  const mode = normalizeTunnelMode(input.mode);
  const port = input.httpsPort == null || input.httpsPort === '' ? undefined : String(input.httpsPort).trim();
  return {
    provider: normalizeTunnelProvider(input.provider), mode, intent: intentOf(text(input.intent).toLowerCase(), mode),
    configPath: normalizeOptionalPath(input.configPath), token: text(input.token), hostname: text(input.hostname).toLowerCase(),
    httpsPort: port === undefined ? undefined : /^\d+$/.test(port) ? Number(port) : Number.NaN,
  };
}

export function validateTunnelStartRequest(request: TunnelStartRequest, capabilities: TunnelCapabilities) {
  return validate(request, capabilities, TunnelServiceError);
}
