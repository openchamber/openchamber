import { createConversationRewindProbe } from '../../host-shared/lib/opencode/conversation-rewind-probe.js';
import { conversationRewindState, type OpenCodeCapabilityState } from '../../host-shared/lib/opencode/server-capabilities.js';
import type { BridgeResponse } from './bridge';
import type { OpenCodeManager } from './opencode';

type CapabilityManager = Pick<OpenCodeManager, 'getApiUrl' | 'getOpenCodeAuthHeaders'>;

const probes = new WeakMap<CapabilityManager, () => Promise<boolean | undefined>>();

const probeFor = (manager: CapabilityManager) => {
  const probe = probes.get(manager) ?? createConversationRewindProbe(() => {
    const baseUrl = manager.getApiUrl();
    return baseUrl ? { baseUrl, headers: manager.getOpenCodeAuthHeaders() } : null;
  });
  probes.set(manager, probe);
  return probe;
};

export async function handleCapabilityBridgeMessage(
  { id, type }: { id: string; type: string }, ctx?: { manager?: CapabilityManager },
): Promise<(BridgeResponse & { data: OpenCodeCapabilityState }) | null> {
  if (type !== 'api:opencode/capabilities') return null;
  const supported = ctx?.manager ? await probeFor(ctx.manager)() : undefined;
  return { id, type, success: true, data: conversationRewindState(supported) };
}
