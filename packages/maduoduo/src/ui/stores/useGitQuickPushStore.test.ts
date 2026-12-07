import { describe, expect, test } from 'bun:test';

import {
  QUICK_PUSH_SUCCESS_AUTO_DISMISS_MS,
  isQuickPushActiveStage,
  isQuickPushCardPinned,
  normalizePersistedGitQuickPushRecords,
  normalizePersistedGitQuickPushTasks,
  shouldShowQuickPushCard,
  useGitQuickPushStore,
  type GitQuickPushRecord,
  type GitQuickPushTask,
} from './useGitQuickPushStore';

const task = (overrides: Partial<GitQuickPushTask> = {}): GitQuickPushTask => ({
  id: 's1:1',
  sessionId: 's1',
  directory: '/repo',
  repoUrl: '',
  branch: 'main',
  stage: 'checking',
  statusKey: 'gitView.quickPush.status.checking',
  steps: [
    { key: 'check', status: 'running' },
    { key: 'commit', status: 'pending' },
    { key: 'sync', status: 'pending' },
    { key: 'push', status: 'pending' },
  ],
  conflictCount: 0,
  error: null,
  updatedAt: 1,
  ...overrides,
});

describe('quick push card state', () => {
  test('pins every stage except noop and success', () => {
    expect(isQuickPushCardPinned('checking')).toBe(true);
    expect(isQuickPushCardPinned('reconciling')).toBe(true);
    expect(isQuickPushCardPinned('conflict')).toBe(true);
    expect(isQuickPushCardPinned('blocked')).toBe(true);
    expect(isQuickPushCardPinned('failed')).toBe(true);
    expect(isQuickPushCardPinned('ready-to-continue')).toBe(true);
    expect(isQuickPushCardPinned('noop')).toBe(false);
    expect(isQuickPushCardPinned('success')).toBe(false);
  });

  test('treats reconciling as an active stage that forbids a second round', () => {
    expect(isQuickPushActiveStage('checking')).toBe(true);
    expect(isQuickPushActiveStage('pushing')).toBe(true);
    expect(isQuickPushActiveStage('reconciling')).toBe(true);
    expect(isQuickPushActiveStage('failed')).toBe(false);
    expect(isQuickPushActiveStage('ready-to-continue')).toBe(false);
  });

  test('never shows noop and hides an auto-dismissed success card after three seconds', () => {
    expect(QUICK_PUSH_SUCCESS_AUTO_DISMISS_MS).toBe(3000);
    expect(shouldShowQuickPushCard('noop', false)).toBe(false);
    expect(shouldShowQuickPushCard('success', false)).toBe(true);
    expect(shouldShowQuickPushCard('success', true)).toBe(false);
    expect(shouldShowQuickPushCard('failed', true)).toBe(true);
  });
});

const record = (createdAt: number, overrides: Partial<GitQuickPushRecord> = {}): GitQuickPushRecord => ({
  id: `s1:${createdAt}`,
  stage: 'success',
  directory: '/repo',
  repoUrl: '',
  branch: 'main',
  statusKey: 'gitView.quickPush.status.committedAndPushed',
  error: null,
  createdAt,
  ...overrides,
});

describe('quick push history records', () => {
  test('appends one record on reaching a terminal stage and skips duplicate terminal updates', () => {
    useGitQuickPushStore.setState({ tasks: { s1: task() }, records: {} });

    useGitQuickPushStore.getState().updateTask('s1', { stage: 'success' });
    const first = useGitQuickPushStore.getState().records.s1 ?? [];
    expect(first).toHaveLength(1);
    expect(first[0].createdAt).toBeGreaterThan(0);

    useGitQuickPushStore.getState().updateTask('s1', { stage: 'success' });
    expect(useGitQuickPushStore.getState().records.s1).toHaveLength(1);

    useGitQuickPushStore.getState().updateTask('s1', { stage: 'noop' });
    expect(useGitQuickPushStore.getState().records.s1).toHaveLength(2);
  });

  test('keeps at most 20 records per session, newest last', () => {
    useGitQuickPushStore.setState({ tasks: { s1: task() }, records: {} });
    for (let index = 0; index < 25; index += 1) {
      useGitQuickPushStore.setState({
        records: { s1: Array.from({ length: index }, (_value, offset) => record(offset + 1)) },
      });
      useGitQuickPushStore.getState().updateTask('s1', { stage: index % 2 === 0 ? 'success' : 'failed' });
    }

    const records = useGitQuickPushStore.getState().records.s1 ?? [];
    expect(records.length).toBeLessThanOrEqual(20);
    expect(records[records.length - 1].createdAt).toBeGreaterThan(records[0].createdAt);
  });

  test('drops draft-keyed, keyless and malformed persisted records', () => {
    const normalized = normalizePersistedGitQuickPushRecords({
      draft: [record(1)],
      s1: [record(2), { ...record(3), statusKey: undefined }, { foo: 'bar' }],
    });

    expect(normalized.draft).toBeUndefined();
    expect(normalized.s1).toHaveLength(1);
    expect(normalized.s1[0].createdAt).toBe(2);
  });

  test('records a cancelled round with step progress when a paused card is closed', () => {
    useGitQuickPushStore.setState({
      tasks: {
        s1: task({
          stage: 'conflict',
          statusKey: 'gitView.quickPush.status.conflictFilesOne',
        }),
      },
      records: {},
    });

    useGitQuickPushStore.getState().clearTask('s1');

    const records = useGitQuickPushStore.getState().records.s1 ?? [];
    expect(records).toHaveLength(1);
    expect(records[0].stage).toBe('cancelled');
    expect(records[0].steps).toHaveLength(4);
    expect(useGitQuickPushStore.getState().tasks.s1).toBeUndefined();
  });

  test('does not add a cancelled record when closing a finished card', () => {
    useGitQuickPushStore.setState({
      tasks: { s1: task({ stage: 'success' }) },
      records: {},
    });

    useGitQuickPushStore.getState().clearTask('s1');

    expect(useGitQuickPushStore.getState().records.s1).toBeUndefined();
    expect(useGitQuickPushStore.getState().tasks.s1).toBeUndefined();
  });

  test('marks failed records as context-shared once', () => {
    useGitQuickPushStore.setState({
      records: {
        s1: [record(1, { stage: 'failed' }), record(2, { stage: 'success' })],
      },
    });

    useGitQuickPushStore.getState().markRecordsContextShared('s1', ['s1:1']);
    const [failed, success] = useGitQuickPushStore.getState().records.s1 ?? [];
    expect(failed.contextSharedAt).toBeNumber();
    expect(success.contextSharedAt).toBeUndefined();

    useGitQuickPushStore.getState().markRecordsContextShared('s1', ['s1:1']);
    expect(useGitQuickPushStore.getState().records.s1?.[0].contextSharedAt).toBe(failed.contextSharedAt);
  });
});

describe('quick push persisted tasks', () => {
  test('downgrades tasks that were running when the page reloaded', () => {
    const normalized = normalizePersistedGitQuickPushTasks({ s1: task() });

    expect(normalized.s1?.stage).toBe('failed');
    expect(normalized.s1?.statusKey).toBe('gitView.quickPush.status.interrupted');
    expect(normalized.s1?.errorKey).toBe('gitView.quickPush.error.interruptedByReload');
    expect(normalized.s1?.steps[0].status).toBe('failed');
  });

  test('restores reconciling as a blocked reconciliation-required task', () => {
    const normalized = normalizePersistedGitQuickPushTasks({
      s1: task({
        stage: 'reconciling',
        statusKey: 'gitView.quickPush.status.reconciling',
        error: 'outcome unknown',
      }),
    });

    expect(normalized.s1?.stage).toBe('blocked');
    expect(normalized.s1?.statusKey).toBe('gitView.quickPush.status.reconciliationRequired');
    expect(normalized.s1?.error).toBe('outcome unknown');
    expect(normalized.s1?.errorKey).toBeUndefined();
  });

  test('drops draft, keyless and malformed persisted tasks', () => {
    const normalized = normalizePersistedGitQuickPushTasks({
      draft: task({ sessionId: 'draft' }),
      s2: { ...task({ sessionId: 's2' }), statusKey: undefined },
      s3: { foo: 'bar' },
    });

    expect(normalized).toEqual({});
  });

  test('keeps at most 30 tasks, newest first', () => {
    const tasks: Record<string, GitQuickPushTask> = {};
    for (let index = 0; index < 35; index += 1) {
      tasks[`s${index}`] = task({ sessionId: `s${index}`, id: `s${index}:1`, updatedAt: index });
    }

    const normalized = normalizePersistedGitQuickPushTasks(tasks);

    expect(Object.keys(normalized)).toHaveLength(30);
    expect(normalized.s34?.updatedAt).toBe(34);
    expect(normalized.s0).toBeUndefined();
  });
});
