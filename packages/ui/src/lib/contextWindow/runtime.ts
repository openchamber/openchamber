import { getMiniChatRuntimeArgs } from '@/lib/desktop';
import { getActiveRelayDescriptor, isRelayModeActive } from '@/lib/relay/runtime-tunnel';
import { getRuntimeBearerTokenSync, getRuntimeExtraHeadersSync } from '@/lib/runtime-auth';
import { getRuntimeApiBaseUrl, getRuntimeKey, isSshForwardedRuntime, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import type { ContextWindowRuntimeState } from './protocol';

export const contextWindowRuntimeKey = (): string => {
  if (isRelayModeActive()) return getRuntimeKey();
  const address = getRuntimeApiBaseUrl() || globalThis.window?.location.origin;
  if (!address) return getRuntimeKey();
  const url = new URL(address);
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
};

export const contextWindowMatchesRuntime = (key: string): boolean => (
  key === contextWindowRuntimeKey() || (key.startsWith('host:') && key === getRuntimeKey())
);

export const contextWindowRuntimeArgs = () => {
  const args = getMiniChatRuntimeArgs();
  return isRelayModeActive() ? args : { ...args, runtimeKey: '', requestHeaders: getRuntimeExtraHeadersSync() };
};

export const readContextWindowRuntimeState = (): ContextWindowRuntimeState => {
  const relay = getActiveRelayDescriptor();
  return {
    apiBaseUrl: getRuntimeApiBaseUrl(),
    clientToken: getRuntimeBearerTokenSync() || null,
    requestHeaders: getRuntimeExtraHeadersSync(),
    runtimeKey: getRuntimeKey(),
    relay: relay ? {
      relayUrl: relay.relayUrl,
      serverId: relay.serverId,
      hostEncPubJwk: {
        kty: 'EC',
        crv: 'P-256',
        x: relay.hostEncPubJwk.x ?? '',
        y: relay.hostEncPubJwk.y ?? '',
      },
    } : null,
    sshForwarded: isSshForwardedRuntime(),
  };
};

const sameRelay = (left: ContextWindowRuntimeState['relay'], right: ContextWindowRuntimeState['relay']): boolean => (
  left === right || (left !== null && right !== null
    && left.relayUrl === right.relayUrl
    && left.serverId === right.serverId
    && left.hostEncPubJwk.kty === right.hostEncPubJwk.kty
    && left.hostEncPubJwk.crv === right.hostEncPubJwk.crv
    && left.hostEncPubJwk.x === right.hostEncPubJwk.x
    && left.hostEncPubJwk.y === right.hostEncPubJwk.y)
);

const headersSignature = (headers: Record<string, string>): string => (
  JSON.stringify(Object.entries(headers).sort(([left], [right]) => left.localeCompare(right)))
);

export const contextWindowRuntimeStateMatches = (left: ContextWindowRuntimeState, right: ContextWindowRuntimeState): boolean => (
  left.apiBaseUrl === right.apiBaseUrl
  && (left.clientToken ?? '') === (right.clientToken ?? '')
  && headersSignature(left.requestHeaders) === headersSignature(right.requestHeaders)
  && left.runtimeKey === right.runtimeKey
  && sameRelay(left.relay, right.relay)
  && left.sshForwarded === right.sshForwarded
);

export const applyContextWindowRuntimeState = (state: ContextWindowRuntimeState): void => {
  switchRuntimeEndpoint({
    apiBaseUrl: state.apiBaseUrl,
    clientToken: state.clientToken,
    requestHeaders: state.requestHeaders,
    runtimeKey: state.runtimeKey,
    relay: state.relay,
    sshForwarded: state.sshForwarded,
  });
};
