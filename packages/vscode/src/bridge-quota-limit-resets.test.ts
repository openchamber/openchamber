import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { handleQuotaLimitResetsBridge } from './bridge-quota-limit-resets';

const LIST = { limitResets: [{ kind: 'general' as const, count: 2, expiresAt: null, spendable: true }], account: '' };

describe('VS Code bridge api:quota:limitResets:get', () => {
  test('reads the reset list of the named provider', async () => {
    const asked: string[] = [];

    const response = await handleQuotaLimitResetsBridge('resets', 'api:quota:limitResets:get', { providerId: 'codex' }, async (providerId) => {
      asked.push(providerId);
      return LIST;
    });

    assert.deepEqual(response, { id: 'resets', type: 'api:quota:limitResets:get', success: true, data: LIST });
    assert.deepEqual(asked, ['codex']);
  });

  test('answers a failed read as a failure, never as an empty list', async () => {
    const response = await handleQuotaLimitResetsBridge('resets', 'api:quota:limitResets:get', { providerId: 'claude' }, async () => {
      throw new Error('API error: 429');
    });

    assert.deepEqual(response, { id: 'resets', type: 'api:quota:limitResets:get', success: false, error: 'API error: 429' });
  });

  test('refuses a request without a provider before reading anything', async () => {
    const asked: string[] = [];

    const response = await handleQuotaLimitResetsBridge('resets', 'api:quota:limitResets:get', {}, async (providerId) => {
      asked.push(providerId);
      return LIST;
    });

    assert.deepEqual(response, { id: 'resets', type: 'api:quota:limitResets:get', success: false, error: 'Provider ID is required' });
    assert.deepEqual(asked, []);
  });
});
