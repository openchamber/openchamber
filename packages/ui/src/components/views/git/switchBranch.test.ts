import { expect, test } from 'bun:test';
import type { GitCommitResult } from '@/lib/api/types';
import { markAmbiguousTransportFailure } from '@/lib/relay/transport-error';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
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

for (const switchDuring of ['commit', 'lost commit reply', 'push'] as const) {
  test(`returning to the original server during ${switchDuring} does not resume Commit and switch`, async () => {
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    const events: string[] = [];
    const losesReply = switchDuring === 'lost commit reply';
    let statusRead = () => {};
    const statusRequested = new Promise<void>((resolve) => { statusRead = resolve; });
    const returnToOriginalServer = () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://server-b.example', runtimeKey: 'server-b' });
      switchRuntimeEndpoint(original);
    };
    const git = {
      checkIsGitRepository: async () => losesReply,
      getGitStatus: async () => {
        statusRead();
        return { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };
      },
      getGitBranches: unused,
      createGitCommit: async (): Promise<GitCommitResult> => {
        events.push('commit');
        if (switchDuring !== 'push') returnToOriginalServer();
        if (losesReply) throw markAmbiguousTransportFailure(new Error('relay tunnel closed'));
        return { success: true, commit: 'abc', branch: 'feature', summary: { changes: 1, insertions: 1, deletions: 0 } };
      },
    };
    try {
      const completion = commitAndSwitchBranch('Save changes', true, {
        branch: 'main', directory: `/project/${switchDuring}`, sourceBranch: 'feature', git,
        push: async (_directory, _branch, isCurrentVisit) => {
          expect(isCurrentVisit()).toBe(true);
          events.push('push');
          returnToOriginalServer();
          expect(isCurrentVisit()).toBe(false);
          return 'Published';
        },
        toast: { success: () => { events.push('success'); }, error: () => { events.push('error'); } },
        t: (key) => key,
        refresh: async () => { events.push('refresh'); },
        closeDialog: () => { events.push('close'); },
        performCheckout: async () => { events.push('checkout'); },
      });
      if (losesReply) {
        await expect(completion).rejects.toThrow('relay tunnel closed');
        await statusRequested;
      } else {
        await completion;
      }
      expect(events).toEqual(switchDuring === 'push' ? ['commit', 'push'] : ['commit']);
    } finally {
      if (getRuntimeKey() !== original.runtimeKey) switchRuntimeEndpoint(original);
    }
  });
}
