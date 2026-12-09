import { describe, expect, test } from 'bun:test';

import { requestGuestPanelItem, useGuestItemStore } from './item-store.ts';

const item = {
  providerId: 'tasks-demo',
  id: 'DEMO-1',
  title: 'Fix the login redirect loop',
  url: 'https://example.com/tasks/DEMO-1',
};

describe('useGuestItemStore', () => {
  test('hands an item to its guest once and leaves other guests alone', () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    useGuestItemStore.getState().setPendingItem('tasks-demo', item);
    useGuestItemStore.getState().setPendingItem('other', { ...item, providerId: 'other', id: 'X-1' });

    expect(useGuestItemStore.getState().takePendingItem('tasks-demo')?.item).toEqual(item);
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo')).toBeNull();
    expect(useGuestItemStore.getState().takePendingItem('other')?.item).toMatchObject({ id: 'X-1' });
  });

  test('a later item for the same guest replaces the earlier one', () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    useGuestItemStore.getState().setPendingItem('tasks-demo', item);
    useGuestItemStore.getState().setPendingItem('tasks-demo', { ...item, id: 'DEMO-2' });
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo')?.item).toMatchObject({ id: 'DEMO-2' });
  });

  test('carries a message item the same way as a chip', () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    const messageItem = {
      kind: 'message' as const,
      action: 'create-task',
      sessionId: 'ses-1',
      sessionTitle: 'Hello',
      directory: '/repo',
      messageId: 'msg-1',
      role: 'assistant' as const,
      text: 'Do it.',
    };
    useGuestItemStore.getState().setPendingItem('tasks-demo', messageItem);
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo')?.item).toEqual(messageItem);
  });

  test('a scoped item stays with its intended panel owner', () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    useGuestItemStore.getState().setPendingItem('tasks-demo', item, 'first-owner');
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo', 'second-owner')).toBeNull();
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo', 'first-owner')?.item).toEqual(item);
  });

  test('a superseded SDK item reports supersession, not delivery or failure', async () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    const first = requestGuestPanelItem('tasks-demo', item, 'owner');
    const second = requestGuestPanelItem('tasks-demo', { ...item, id: 'DEMO-2' }, 'owner');
    expect(await first).toBe('superseded');
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo', 'owner')).toBeNull();
    const pending = useGuestItemStore.getState().pendingItemByGuest['tasks-demo'];
    expect(pending.item).toMatchObject({ id: 'DEMO-2' });
    pending.finish?.('delivered');
    expect(await second).toBe('delivered');
    expect(useGuestItemStore.getState().pendingItemByGuest['tasks-demo']).toBeUndefined();
  });

  test('an item parked by another source supersedes a waiting request, and only the new item stays', async () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    const request = requestGuestPanelItem('tasks-demo', item, 'owner');
    useGuestItemStore.getState().setPendingItem('tasks-demo', { ...item, id: 'DEMO-2' }, 'owner');
    expect(await request).toBe('superseded');
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo', 'owner')?.item).toMatchObject({ id: 'DEMO-2' });
    expect(useGuestItemStore.getState().takePendingItem('tasks-demo', 'owner')).toBeNull();
  });

  test('a request the panel never takes fails and leaves nothing to replay', async () => {
    useGuestItemStore.setState({ pendingItemByGuest: {} });
    expect(await requestGuestPanelItem('tasks-demo', item, 'owner', Date.now() + 20)).toBe('failed');
    expect(useGuestItemStore.getState().pendingItemByGuest['tasks-demo']).toBeUndefined();
  });
});
