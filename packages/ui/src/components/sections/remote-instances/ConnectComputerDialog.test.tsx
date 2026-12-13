import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { ClientAuthAPI } from '@/lib/api/types';

test('a computer gets a copyable link and a phone gets a QR code in the same dialog', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event,
    CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => Response.json({}, { status: 404 }),
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ConnectComputerDialog } = await import('./ConnectComputerDialog');
  const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
  useEnterprisePolicyStore.setState({ status: 'known', remoteMachines: true });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const calls: unknown[] = [];
  const clientAuth: ClientAuthAPI = {
    createPairingSession: async (input) => {
      calls.push(input);
      return { pairing: { id: 'fixture', secret: 'fixture' }, server: { label: 'This computer', candidates: [{ type: 'lan', url: 'http://192.0.2.4:3194' }] } };
    },
    listClients: async () => [],
    createClient: async () => { throw new Error('Unexpected createClient'); },
    revokeClient: async () => ({ revoked: false }),
    setAgentsOff: async () => undefined,
    listPendingPairings: async () => [],
    cancelPairing: async () => ({ cancelled: false }),
    getPairingTransports: async () => ({ local: null, lan: null, relayAvailable: false }),
    getRelayHostStatus: async () => ({ identityConflict: false }),
    resetRelayIdentity: async () => ({ identityConflict: false }),
  };
  const settings = { localUrl: null, lanUrl: 'http://192.0.2.4:3194', relayAvailable: false };
  const render = (key: string, onCreated: () => void = () => undefined) => act(async () => root.render(
    <I18nProvider><ConnectComputerDialog key={key} clientAuth={clientAuth} options={settings} onCreated={onCreated} onClose={() => undefined} /></I18nProvider>,
  ));
  const button = (text: string) => [...document.querySelectorAll<HTMLElement>('button, [role="button"][aria-pressed] .typography-settings-field-label')].find((item) => item.textContent === text);
  const dialog = () => document.querySelector('[role="dialog"]');
  try {
    await render('computer');
    expect(dialog()?.textContent).toContain('Name of the other computer');
    expect(dialog()?.querySelector('input')?.getAttribute('placeholder')).toBe('e.g. Work laptop');
    expect(dialog()?.querySelector('[role="group"][aria-label="Where will you use this device?"]')?.closest('[inert]')).not.toBeNull();
    await act(async () => button('Create link')?.click());
    expect(button('Copy link')).toBeDefined();
    expect(dialog()?.querySelector('code')?.textContent).toContain('&computer=1');
    expect(dialog()?.querySelector('img')).toBeNull();
    expect(calls[0]).toMatchObject({ allowedClientKinds: ['hub'] });
    let reportPhoneCreated = () => {};
    const phoneCreated = new Promise<void>((resolve) => { reportPhoneCreated = resolve; });
    await render('phone', reportPhoneCreated);
    await act(async () => button('Phone (QR code)')?.click());
    expect(document.getElementById('pairing-computer-name')?.closest('[inert]')).not.toBeNull();
    expect(dialog()?.querySelector('[role="group"][aria-label="Where will you use this device?"]')?.closest('[inert]')).toBeNull();
    expect(button('Create link')).toBeUndefined();
    await act(async () => {
      button('Create QR code')?.click();
      await phoneCreated;
    });
    expect(dialog()?.querySelector('img')?.getAttribute('src')?.startsWith('data:image/png;')).toBe(true);
    expect(calls[1]).toMatchObject({ allowedClientKinds: ['mobile', 'desktop'] });
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
