import { beforeEach, describe, expect, test } from 'bun:test';

import { useGitQuickPushStore, type GitQuickPushTask } from '@maduoduo/ui/stores/useGitQuickPushStore';
import { markQuickPushTaskReadyToContinue } from './view-state';

const task = (overrides: Partial<GitQuickPushTask> = {}): GitQuickPushTask => ({
  id: 's1:1',
  sessionId: 's1',
  directory: '/repo',
  repoUrl: '',
  branch: 'main',
  stage: 'conflict',
  statusKey: 'gitView.quickPush.status.conflictFilesOne',
  steps: [],
  conflictCount: 1,
  error: null,
  updatedAt: 1,
  ...overrides,
});

beforeEach(() => {
  useGitQuickPushStore.setState({ tasks: {} });
});

describe('quick push conflict continuation', () => {
  test('moves a conflict task to ready-to-continue when all files are resolved', () => {
    useGitQuickPushStore.setState({ tasks: { s1: task() } });

    markQuickPushTaskReadyToContinue('s1');

    const next = useGitQuickPushStore.getState().tasks.s1;
    expect(next?.stage).toBe('ready-to-continue');
    expect(next?.statusKey).toBe('gitView.quickPush.status.readyToContinue');
  });

  test('does not change a task that is not waiting on conflicts', () => {
    useGitQuickPushStore.setState({ tasks: { s1: task({ stage: 'failed' }) } });

    markQuickPushTaskReadyToContinue('s1');

    expect(useGitQuickPushStore.getState().tasks.s1?.stage).toBe('failed');
  });

  test('ignores a missing session', () => {
    markQuickPushTaskReadyToContinue(null);
    expect(useGitQuickPushStore.getState().tasks).toEqual({});
  });
});
