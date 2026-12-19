import { openCodeServerCapabilityState, type OpenCodeCapabilitySnapshot } from '../opencode/server-capabilities.js';

const BASE_CAPABILITIES = [
  'api.health.v1',
  'api.runtime-url.v1',
  'api.raw-file.v1',
  'api.notifications.emit.v1',
  'realtime.sse.v1',
  'realtime.websocket.global-events.v1',
  'terminal.websocket.v1',
  'api.message-part-shells.v1',
  'api.cold-message-window.v1',
  'api.session-index.v1',
  'api.session-roots-only.v1',
];

export interface ServerCompatibilityPayload {
  apiVersion: 1;
  minClientApiVersion: 1;
  capabilities: string[];
  pendingCapabilities: string[];
}

export const serverCompatibility = async (
  openCodeSnapshot: OpenCodeCapabilitySnapshot, readUpstreamSupport?: () => Promise<boolean | undefined>,
): Promise<ServerCompatibilityPayload> => {
  const { capabilities, pendingCapabilities } = await openCodeServerCapabilityState(openCodeSnapshot, readUpstreamSupport);
  return {
    apiVersion: 1,
    minClientApiVersion: 1,
    capabilities: [...BASE_CAPABILITIES, ...capabilities],
    pendingCapabilities,
  };
};
