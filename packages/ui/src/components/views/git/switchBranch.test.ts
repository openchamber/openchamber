import { expect, test } from 'bun:test';
import type { GitCommitResult } from '@/lib/api/types';
import { commitAndSwitchBranch } from './switchBranch';

const unused = async (): Promise<never> => { throw new Error('unused'); };

test('Commit and switch checks out the branch after the commit or its push, and stays on the committed branch after a failed push', async () => {
  for (const outcome of ['published', 'failed', 'local'] as const) {
    const events: string[] = [];
    const git = {
      checkIsGitRepository: unused, getGitStatus: unused, getGitBranches: unused,
      createGitCommit: async (directory: string): Promise<GitCommitResult> => {
        events.push(`commit:${directory}`);
        return { success: true, commit: 'abc', branch: 'feature', summary: { changes: 1, insertions: 1, deletions: 0 } };
      },
    };
    await commitAndSwitchBranch('Save changes', outcome !== 'local', {
      branch: 'main',
      directory: '/project/nested',
      sourceBranch: 'feature',
      git,
      push: async () => {
        events.push('publish');
        if (outcome === 'failed') throw new Error('Push rejected');
        return 'Published';
      },
      toast: { success: () => {}, error: () => { events.push('error'); } },
      t: (key) => key,
      refresh: async () => { events.push('refresh'); },
      closeDialog: () => { events.push('close'); },
      performCheckout: async (branch) => { events.push(`checkout:${branch}`); },
    });
    expect(events).toEqual(outcome === 'local'
      ? ['commit:/project/nested', 'refresh', 'close', 'checkout:main']
      : outcome === 'failed'
        ? ['commit:/project/nested', 'publish', 'error', 'refresh', 'close']
        : ['commit:/project/nested', 'publish', 'refresh', 'close', 'checkout:main']);
  }
});
