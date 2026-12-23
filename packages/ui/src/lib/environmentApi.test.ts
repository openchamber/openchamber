import { expect, test } from 'bun:test';

import { fetchUserEnvironment, isSecretRouteChange, updateProjectEnvironment, updateUserEnvironment } from './environmentApi';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from './runtime-switch';

const FAKE_VALUE = 'fake-secret-value-for-tests';

test('sends a secret\'s value only over the connection the server allowed it on, never follows a redirect with it, and removes from anywhere', async () => {
  const bodies: string[] = [];
  const redirects: (RequestRedirect | undefined)[] = [];
  const originalFetch = globalThis.fetch;
  const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ''));
    redirects.push(init?.redirect);
    return Response.json({ names: [], command: null, secrets: [], status: null, canSaveSecrets: true });
  }, originalFetch);
  try {
    const allowed = await fetchUserEnvironment();
    // Same server, new address: the phone left HTTPS for the LAN.
    switchRuntimeEndpoint({ apiBaseUrl: 'http://192.168.1.50:3000', runtimeKey: original.runtimeKey });

    const user = await updateUserEnvironment({ secrets: { API_TOKEN: FAKE_VALUE } }, allowed.secretRoute).catch((error: unknown) => error);
    const project = await updateProjectEnvironment('path_a', { secrets: { API_TOKEN: FAKE_VALUE } }, allowed.secretRoute).catch((error: unknown) => error);
    expect([isSecretRouteChange(user), isSecretRouteChange(project)]).toEqual([true, true]);
    expect(bodies.some((body) => body.includes(FAKE_VALUE))).toBe(false);

    await updateUserEnvironment({ secrets: { API_TOKEN: null }, variables: { DEBUG: '1' } }, allowed.secretRoute);
    const askedAgain = await fetchUserEnvironment();
    await updateUserEnvironment({ secrets: { API_TOKEN: FAKE_VALUE } }, askedAgain.secretRoute);
    expect(bodies.filter((body) => body.includes(FAKE_VALUE))).toHaveLength(1);

    await updateProjectEnvironment('path_a', { secrets: { API_TOKEN: FAKE_VALUE } }, askedAgain.secretRoute);
    const redirectsOfValues = redirects.filter((_redirect, index) => bodies[index].includes(FAKE_VALUE));
    expect(redirectsOfValues).toEqual(['error', 'error']);
    expect(redirects[bodies.findIndex((body) => body.includes('"API_TOKEN":null'))]).toBeUndefined();
  } finally {
    globalThis.fetch = originalFetch;
    switchRuntimeEndpoint(original);
  }
});
