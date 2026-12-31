import { pinnedRelayUrlOf, readEnterprisePolicy } from './lib/enterprise-mode.js';
import { isString } from './lib/shared/guards.js';

export const DEFAULT_RELAY_URL = 'wss://relay.openchamber.dev/ws';
export const pinnedRelayUrl = () => pinnedRelayUrlOf(readEnterprisePolicy());
export function normalizeRelayUrl(value: string | null | undefined) {
  const raw = isString(value) ? value.trim() : '';
  if (!URL.canParse(raw)) return DEFAULT_RELAY_URL;
  const { protocol } = new URL(raw);
  return protocol === 'wss:' || protocol === 'ws:' ? raw : DEFAULT_RELAY_URL;
}
