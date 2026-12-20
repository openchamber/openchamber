import { describe, expect, test } from 'bun:test';

import type { SyncStatus } from '@/lib/account/storage';

import { enrolmentWaitingText, syncStatusLine } from './storageStatusText';

const t = (key: string) => key;

const synced = (state: 'idle' | 'needs-choice'): SyncStatus => ({
  configured: true,
  policy: { accountSync: true, accountSyncSecrets: true },
  kinds: {},
  status: {
    state: 'idle',
    lastSyncedAt: 1_700_000_000_000,
    namespaces: { profile: { state, lastSyncedAt: null, pending: 0, conflicts: [], deferred: [], skipped: [], rejected: [], pendingDeletes: null, error: null } },
  },
});

describe('the sync line on Account', () => {
  test('a first sync waiting on the person\'s choice says so instead of a sync time', () => {
    expect(syncStatusLine(t, 'en', synced('needs-choice'), true)).toEqual({ text: 'settings.account.storage.status.needsChoice', tone: 'warning', busy: false });
    expect(syncStatusLine(t, 'en', synced('idle'), false)).toMatchObject({ text: 'settings.account.storage.status.syncedAt', tone: 'muted' });
  });
});

describe('a device being added by comparing codes', () => {
  test('waits on its own confirmation, then on the other device, never on a generic approval', () => {
    expect(enrolmentWaitingText(t, { match: '411303', matchConfirmed: false })).toBe('settings.account.storage.code.matchWaitingHere');
    expect(enrolmentWaitingText(t, { match: '411303', matchConfirmed: true })).toBe('settings.account.storage.code.matchConfirmedWaiting');
    expect(enrolmentWaitingText(t, { match: null, matchConfirmed: false })).toBe('settings.account.storage.code.waiting');
  });
});
