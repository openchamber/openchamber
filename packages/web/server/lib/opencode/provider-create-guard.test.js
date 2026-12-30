import { describe, expect, it, vi } from 'vitest';
import { refuseProviderCreate } from './provider-create-guard.js';

const layers = (...present) => Object.fromEntries(['user', 'project', 'custom'].map((name) => [name, { exists: present.includes(name) }]));
const check = (overrides) => refuseProviderCreate({
  providerId: 'company', scope: 'project', sources: layers(), disabledProviders: [], hasSavedCredential: async () => false, ...overrides,
});
const saved = async () => true;

describe('creating a provider', () => {
  it('allows a new ID with no saved key', async () => {
    expect(await check({})).toBeNull();
    expect(await check({ scope: 'user' })).toBeNull();
  });

  it('refuses an ID whose key belongs to a provider outside this project, in either scope', async () => {
    expect((await check({ hasSavedCredential: saved }))?.code).toBe('provider_key_shared');
    expect((await check({ scope: 'user', hasSavedCredential: saved }))?.code).toBe('provider_key_shared');
  });

  it('lets an existing entry be edited or retried with its own key', async () => {
    const hasSavedCredential = vi.fn(saved);
    expect(await check({ sources: layers('project'), hasSavedCredential })).toBeNull();
    expect(await check({ scope: 'user', sources: layers('user'), hasSavedCredential })).toBeNull();
    expect(hasSavedCredential).not.toHaveBeenCalled();
  });

  it('refuses a disabled ID in a project, and still lets a global save enable it', async () => {
    expect((await check({ disabledProviders: ['company'] }))?.code).toBe('provider_disabled');
    expect(await check({ scope: 'user', disabledProviders: ['company'] })).toBeNull();
    expect((await check({ scope: 'user', disabledProviders: ['company'], hasSavedCredential: saved }))?.code).toBe('provider_key_shared');
  });

  it('refuses rather than assuming there is no key when the lookup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await check({ hasSavedCredential: async () => { throw new Error('offline'); } }))?.code).toBe('provider_key_unknown');
    error.mockRestore();
  });
});
