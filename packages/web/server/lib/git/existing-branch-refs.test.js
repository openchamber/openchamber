import { describe, expect, it, vi } from 'vitest';

import { assertValidBranchName } from './existing-branch-refs.js';

const probeAnswering = (result) => vi.fn(async () => result);

describe('assertValidBranchName', () => {
  it('accepts a name git accepts as a literal ref', async () => {
    const probe = probeAnswering({ success: true, exitCode: 0 });
    await expect(assertValidBranchName('feature/one', probe)).resolves.toBeUndefined();
    expect(probe).toHaveBeenCalledWith('feature/one');
  });

  it('refuses a name git rejects as a client error', async () => {
    await expect(assertValidBranchName('@{-1}', probeAnswering({ success: false, exitCode: 1 })))
      .rejects.toMatchObject({ statusCode: 400, message: 'Invalid branch name' });
  });

  it('refuses option-shaped and empty names without asking git', async () => {
    const probe = probeAnswering({ success: true, exitCode: 0 });
    for (const name of ['-D', '--all', '', 'a\0b']) {
      await expect(assertValidBranchName(name, probe)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(probe).not.toHaveBeenCalled();
  });

  it.each([
    ['a timed-out probe', { success: false, exitCode: null, timedOut: true, message: 'Git did not answer' }],
    ['a probe that failed to launch', { success: false, exitCode: null, spawnFailed: true, message: 'spawn git ENOENT' }],
  ])('keeps %s as a server failure', async (_label, result) => {
    const rejection = assertValidBranchName('feature', probeAnswering(result));
    await expect(rejection).rejects.toThrow(result.message);
    await expect(rejection).rejects.not.toMatchObject({ statusCode: 400 });
  });
});
