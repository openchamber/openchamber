import { expect, test } from 'bun:test';

import { initializeRuntimeEndpoint, switchRuntimeEndpoint } from '@/lib/runtime-switch';

import { confirmPhoneEnterpriseMode } from './phoneEnterprise';

test('a phone connected to no server is under no policy, and a connected one obeys its server', async () => {
  initializeRuntimeEndpoint({ apiBaseUrl: null, runtimeKey: null });
  let reads = 0;
  const enterpriseServer = async () => {
    reads += 1;
    return true;
  };
  expect(await confirmPhoneEnterpriseMode(enterpriseServer)).toBe(false);
  expect(reads).toBe(0);

  switchRuntimeEndpoint({ apiBaseUrl: 'http://enterprise.test', runtimeKey: 'enterprise' });
  expect(await confirmPhoneEnterpriseMode(enterpriseServer)).toBe(true);
  expect(await confirmPhoneEnterpriseMode(async () => null)).toBe(null);
});
