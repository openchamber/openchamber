import { describe, expect, it } from 'vitest';

import { assertValidBranchName } from './existing-branch-refs.js';

const probeAnswering = (result) => async () => result;

describe('assertValidBranchName', () => {
  it('accepts a name git accepts', async () => {
    await expect(assertValidBranchName('feature', probeAnswering({ success: true, exitCode: 0 }))).resolves.toBeUndefined();
  });

  it('refuses a name git rejects', async () => {
    await expect(assertValidBranchName('a..b', probeAnswering({ success: false, exitCode: 1 }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('keeps a probe that could not run as a server failure', async () => {
    const rejection = assertValidBranchName('feature', probeAnswering({ success: false, exitCode: null, message: 'Git did not answer' }));
    await expect(rejection).rejects.toThrow('Git did not answer');
    await expect(rejection).rejects.not.toMatchObject({ statusCode: 400 });
  });
});
