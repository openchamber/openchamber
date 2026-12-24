import { describe, expect, it, vi } from 'vitest';
import { createLinkedReadContextValidator } from './linked-read-context.js';
import type { RepositoryResolution } from './binding-service-contracts.js';
import type { ReadContextRequest } from './provider-contract.js';

const endpoint = { displayUrl: 'https://git.example.com/acme/app.git', fingerprint: 'f' };
const repository = (remotes: string[]): RepositoryResolution => ({
  supported: true, repositoryId: 'repo-1', configRevision: '1', bare: false,
  remotes: remotes.map((name) => ({ name, fetch: endpoint, push: endpoint })),
});
const notGit: RepositoryResolution = { supported: false, reason: 'not-git-repository' };
const request: ReadContextRequest = {
  directory: '/work', provider: 'github', instance: 'github.com', accountId: 'account',
  repositoryId: '', bindingRevision: 0, primaryRemote: '', linked: true,
};

const setup = (resolution: RepositoryResolution) => {
  const validateBound = vi.fn(async () => { throw new Error('bound validation'); });
  const resolveRepository = vi.fn(async () => resolution);
  return { validateBound, resolveRepository, validate: createLinkedReadContextValidator({ validateBound, resolveRepository }) };
};

describe('linked read context', () => {
  it.each([['a repository without remotes', repository([]), 'repo-1'], ['a folder outside Git', notGit, '']])('reads a link with the named account from %s', async (_name, resolution, repositoryId) => {
    const { validate, validateBound } = setup(resolution);
    await expect(validate(request)).resolves.toEqual({
      directory: '/work', provider: 'github', instance: 'github.com', accountId: 'account', repositoryId, bindingRevision: 0, primaryRemote: '',
    });
    expect(validateBound).not.toHaveBeenCalled();
  });

  it('refuses a linked read without a binding once the repository has a remote', async () => {
    const { validate } = setup(repository(['origin']));
    await expect(validate(request)).rejects.toMatchObject({ code: 'SOURCE_CONTROL_BINDING_CONTEXT_MISMATCH', status: 409 });
  });

  it('leaves every other read to the binding', async () => {
    const { validate, resolveRepository } = setup(repository([]));
    await expect(validate({ ...request, linked: undefined })).rejects.toThrow('bound validation');
    await expect(validate({ ...request, primaryRemote: 'origin' })).rejects.toThrow('bound validation');
    expect(resolveRepository).not.toHaveBeenCalled();
  });

  it.each([['provider', 'no such provider'], ['accountId', ''], ['instance', '']])('refuses an invalid %s', async (field, value) => {
    const { validate } = setup(repository([]));
    await expect(validate({ ...request, [field]: value })).rejects.toMatchObject({ status: 400 });
  });
});
