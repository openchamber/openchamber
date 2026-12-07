import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { RemoteClientRecord } from '@/lib/api/types';

test('revokes only the selected way a computer can use this computer', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element,
    Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), localStorage: browser.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ConnectedDevicesList } = await import('./ConnectedDevicesList');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const hub = (overrides: Partial<RemoteClientRecord>): RemoteClientRecord => ({ id: 'hub-1', label: 'laptop', createdAt: '2026-01-01T17:01:00Z', lastUsedAt: null, revokedAt: null, clientKind: 'hub', ...overrides });
  const revoked: string[] = [];
  const render = (clients: RemoteClientRecord[]) => act(async () => root.render(
    <I18nProvider><ConnectedDevicesList clients={clients} pending={[]} loading={false} onRevoke={(client) => revoked.push(client.id)} onCancelPending={() => undefined} /></I18nProvider>,
  ));
  try {
    const paired = hub({ id: 'paired', authMethod: 'pairing' });
    const account = hub({ id: 'account', authMethod: 'account-grant' });
    await render([paired, account, hub({ id: 'expired', expiresAt: '2026-01-02T00:00:00Z' })]);
    expect(host.textContent).toContain('by pairing link');
    expect(host.textContent).toContain('through your account');
    expect(host.textContent).not.toContain('(hub)');
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(["Revoke laptop's access", "Revoke laptop's access"]);
    await act(async () => buttons[0]?.click());
    expect(revoked).toEqual(['paired']);

    await render([{ ...paired, revokedAt: '2026-01-02T00:00:00Z' }, account]);
    expect(host.textContent).not.toContain('by pairing link');
    expect(host.textContent).toContain('through your account');
    expect(host.querySelectorAll('button')).toHaveLength(1);
    await act(async () => host.querySelector('button')?.click());
    expect(revoked).toEqual(['paired', 'account']);
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
