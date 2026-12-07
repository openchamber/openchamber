import type { UpstreamKey } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { applyMessageQueueUpdatedEvent, useMessageQueueStore } from '@/stores/messageQueueStore';

const upstreamOwners = (): UpstreamKey[] => [
  ...Array.from(useSpacesStore.getState().spaces.keys(), (spaceId): UpstreamKey => `space:${spaceId}`),
  ...Array.from(useNodesStore.getState().nodes.keys(), (nodeId): UpstreamKey => `node:${nodeId}`),
];

export const subscribeMessageQueueSync = (runtimeKey: string): (() => void) => {
  const read = new Set<UpstreamKey>();
  const refreshOwner = (owner: UpstreamKey) => {
    read.add(owner);
    void useMessageQueueStore.getState().refreshUpstreamQueue(owner);
  };
  const readNewOwners = () => {
    if (runtimeKey !== getRuntimeKey()) return;
    for (const owner of upstreamOwners()) if (!read.has(owner)) refreshOwner(owner);
  };

  readNewOwners();
  const unsubscribeSpaces = useSpacesStore.subscribe((state, previous) => {
    if (state.spaces !== previous.spaces) readNewOwners();
  });
  const unsubscribeNodes = useNodesStore.subscribe((state, previous) => {
    if (state.nodes !== previous.nodes) readNewOwners();
  });
  const unsubscribeEvents = subscribeOpenchamberEvents((event) => {
    if (runtimeKey !== getRuntimeKey()) return;
    if (event.type === 'event-stream-ready') {
      void useMessageQueueStore.getState().resync().catch(() => undefined);
      for (const owner of upstreamOwners()) refreshOwner(owner);
    } else if (event.type === 'space-queue-stream') {
      refreshOwner(`space:${event.spaceId}`);
    } else if (event.type === 'node-queue-stream') {
      refreshOwner(`node:${event.nodeId}`);
    } else if (event.type === 'openchamber:message-queue.updated') {
      applyMessageQueueUpdatedEvent(event, runtimeKey);
    }
  });
  return () => {
    unsubscribeSpaces();
    unsubscribeNodes();
    unsubscribeEvents();
  };
};
