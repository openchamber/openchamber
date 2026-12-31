import { afterEach, expect, test } from 'bun:test';
import { act } from 'react';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment({ fakeTimers: false });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let passwordEnabled = true;
environment.respond(async (url) => {
  if (url.pathname === '/auth/passkey/status') return Response.json({ enabled: passwordEnabled, hasPasskeys: false });
  if (url.pathname === '/api/passkeys') return Response.json({ passkeys: [] });
  throw new Error(`Unexpected request: ${url}`);
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { PasskeySettings } = await import('./PasskeySettings');

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()?.(); });

const render = async (page: { secure: boolean; password: boolean }) => {
  Object.defineProperty(window, 'isSecureContext', { value: page.secure, configurable: true });
  passwordEnabled = page.password;
  const host = document.createElement('div');
  const root = createRoot(host);
  cleanups.push(() => act(async () => root.unmount()));
  await act(async () => root.render(<I18nProvider><PasskeySettings /></I18nProvider>));
  await act(async () => { await environment.settle(); });
  return host.textContent ?? '';
};

const PASSWORD_REASON = 'UI password lock';

test('on plain HTTP the section names HTTPS as the reason, whatever the password', async () => {
  for (const password of [true, false]) {
    const text = await render({ secure: false, password });
    expect(text).toContain('Passkeys work only over HTTPS');
    expect(text).not.toContain(PASSWORD_REASON);
    expect(text).not.toContain('No passkeys saved');
  }
});

test('over HTTPS the section asks for the UI password only while it is off', async () => {
  expect(await render({ secure: true, password: false })).toContain(PASSWORD_REASON);
  expect(await render({ secure: true, password: true })).not.toContain(PASSWORD_REASON);
});
