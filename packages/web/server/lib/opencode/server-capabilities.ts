export const CONVERSATION_ONLY_REWIND_CAPABILITY = 'api.session-revert-conversation-only.v1';

export interface OpenCodeCapabilitySnapshot {
  openCodeRunning?: boolean;
  opencodeBinarySource?: string | null;
  opencodeLaunchWrapperType?: string | null;
}

export interface OpenCodeCapabilityState {
  capabilities: string[];
  pendingCapabilities: string[];
}

export const conversationRewindState = (supported: boolean | undefined): OpenCodeCapabilityState => ({
  capabilities: supported === true ? [CONVERSATION_ONLY_REWIND_CAPABILITY] : [],
  pendingCapabilities: supported === undefined ? [CONVERSATION_ONLY_REWIND_CAPABILITY] : [],
});

const runsOwnBundledServer = (snapshot: OpenCodeCapabilitySnapshot) => snapshot.opencodeLaunchWrapperType === 'bundled-server'
  && snapshot.opencodeBinarySource !== 'external' && snapshot.opencodeBinarySource !== 'shared-service';

export const openCodeServerCapabilityState = async (
  snapshot: OpenCodeCapabilitySnapshot, readUpstreamSupport?: () => Promise<boolean | undefined>,
): Promise<OpenCodeCapabilityState> => {
  if (snapshot.openCodeRunning !== true) return conversationRewindState(undefined);
  if (runsOwnBundledServer(snapshot)) return conversationRewindState(true);
  return conversationRewindState(await readUpstreamSupport?.().catch(() => undefined));
};
