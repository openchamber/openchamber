import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { RemoteClientRecord } from '@/lib/api/types';

test('names another OpenChamber by the access it holds, and a revoked one by its revoked pairing link without a Revoke button', async () => {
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
  const render = (clients: RemoteClientRecord[]) => act(async () => root.render(
    <I18nProvider><ConnectedDevicesList clients={clients} pending={[]} loading={false} onRevoke={() => undefined} onCancelPending={() => undefined} onClearRevoked={() => undefined} /></I18nProvider>,
  ));
  try {
    await render([hub({})]);
    expect(host.textContent).toContain('laptop· access to this machine');
    expect(host.textContent).not.toContain('(hub)');
    expect(host.textContent).toContain("Revoke laptop's access");

    await render([hub({ revokedAt: '2026-01-02T00:00:00Z' })]);
    expect(host.textContent).toContain("laptop's pairing link was revoked");
    expect(host.textContent).not.toContain("Revoke laptop's access");
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
