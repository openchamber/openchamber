import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

test('shows approvals and account invitations while the computer list lives in Machines', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const account = {
    id: 'acc-test', email: 'test@example.com', firstName: null, lastName: null, hasAvatar: false, managedBy: null,
    siteUrl: 'https://openchamber.example', signedInAt: 1, checkedAt: 1, owner: true,
  };
  const status = { available: true as const, apiHost: 'openchamber.example', production: true, accounts: [account], signIn: null, reachable: true, machine: null };
  const keys = {
    accounts: [{
      accountId: account.id, keys: 'ready', syncs: true, draft: null, enrolment: null, enrolmentEnded: null,
      pendingEnrolments: [{ id: 'pending-1', deviceId: 'pending-device', deviceName: 'New laptop', kind: 'desktop', createdAt: 1 }],
      devices: [{ id: 'device-old', name: 'Old laptop', kind: 'desktop', current: false }],
      generation: 1, waitingRevocations: 0, error: null,
    }],
  };
  const requested: string[] = [];
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string) => {
      const path = new URL(input, browser.location.href).pathname;
      requested.push(path);
      if (path.endsWith('/status') && !path.includes('/sync/')) return Response.json(status);
      if (path.endsWith('/refresh') && !path.includes('/keys/')) return Response.json({ status, signedOutRemotely: [] });
      if (path.endsWith('/keys') || path.endsWith('/keys/refresh')) return Response.json(keys);
      if (path.endsWith('/sync/status')) return Response.json({ configured: false, policy: { accountSync: true, accountSyncSecrets: false }, kinds: {}, status: null });
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useOpenChamberAccountStore } = await import('@/stores/useOpenChamberAccountStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { AccountPage } = await import('./AccountPage');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  useOpenChamberAccountStore.setState({ status });
  try {
    await act(async () => root.render(<I18nProvider><AccountPage /></I18nProvider>));
    expect(host.textContent).toContain('Devices asking to be added');
    expect(host.textContent).toContain('New laptop');
    expect(host.textContent).toContain('Add a device to this account');
    expect(host.textContent).toContain('Manage devices on the website');
    expect(host.textContent).not.toContain('My machines');
    expect(host.textContent).not.toContain('Old laptop');
    expect(requested.some((path) => path.endsWith('/machines'))).toBe(false);
    const link = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Your computers are in Settings › Machines');
    await act(async () => link?.click());
    expect(useUIStore.getState().settingsPage).toBe('remote-instances');
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
