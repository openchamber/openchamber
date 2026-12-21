import { describe, expect, test } from 'bun:test';

import type { AccountKeys } from '@/lib/account/storage';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';
import { accountDevicesOf, otherRunnerOf } from './scheduledTaskDevice';

const account = (devices: AccountKeys['devices']): AccountKeys => ({
  accountId: 'acc', keys: 'ready', syncs: true, draft: null, enrolment: null, enrolmentEnded: null, pendingEnrolments: [],
  devices, generation: 1, waitingRevocations: 0, error: null,
});
const devices = accountDevicesOf([account([
  { id: 'dev_here', name: 'Work laptop', kind: 'desktop', current: true },
  { id: 'dev_home', name: 'Home Mac', kind: 'desktop', current: false },
  { id: 'dev_blank', name: null, kind: 'desktop', current: false },
])]);
const task = (fields: Partial<ScheduledTask>): ScheduledTask => ({
  id: 't1', name: 'Nightly', enabled: false, schedule: { kind: 'daily' }, execution: { prompt: 'Go' }, state: { createdAt: 1, updatedAt: 1 }, ...fields,
});

describe('which machine runs a synced scheduled task', () => {
  test('names the other machine that runs it', () => {
    expect(otherRunnerOf(task({ runsOn: 'dev_home', syncEnabled: true }), devices)).toEqual({ id: 'dev_home', name: 'Home Mac' });
  });

  test('has no name for a machine the account does not list or did not name', () => {
    expect(otherRunnerOf(task({ runsOn: 'dev_gone', syncEnabled: true }), devices)).toEqual({ id: 'dev_gone', name: null });
    expect(otherRunnerOf(task({ runsOn: 'dev_blank', syncEnabled: true }), devices)).toEqual({ id: 'dev_blank', name: null });
  });

  test('says nothing when the task runs here, is paused everywhere, or was never synced', () => {
    expect(otherRunnerOf(task({ runsOn: 'dev_here', syncEnabled: true }), devices)).toBeNull();
    expect(otherRunnerOf(task({ runsOn: 'dev_home', syncEnabled: true, enabled: true }), devices)).toBeNull();
    expect(otherRunnerOf(task({ runsOn: 'dev_home', syncEnabled: false }), devices)).toBeNull();
    expect(otherRunnerOf(task({}), devices)).toBeNull();
  });

  test('says nothing about another machine when accounts are not available', () => {
    expect(otherRunnerOf(task({ runsOn: 'dev_home', syncEnabled: true }), null)).toBeNull();
    expect(otherRunnerOf(task({ runsOn: 'dev_gone', syncEnabled: true }), null)).toBeNull();
  });
});
