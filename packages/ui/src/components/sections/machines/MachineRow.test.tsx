import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ComponentProps } from 'react';
import '@/stores/useDirectoryStore';
import type { Machine } from '@/lib/locations/nodes-api';

const machine = (overrides: Partial<Machine>): Machine => ({
  id: '0123456789ab', linked: true, removal: null, name: 'Workshop', serverId: 'server-test', source: 'pairing',
  routes: [{ kind: 'ssh', label: 'workshop → 127.0.0.1:3000', url: null }], auto: true, agents: true, showInSidebar: true, addedAt: '', lastSeenAt: null, last: { version: '2.9.0', platform: 'linux', capabilities: [] },
  reach: 'online', route: 'ssh', error: null, errorCode: null, slots: { total: 4, busy: 0, free: 4 }, projects: [], satellite: [], checkedAt: null,
  ...overrides,
});

test('shows one row per project, the offline and revoked states with their action, and plain route words', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const retried: string[] = [];
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element,
    Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), localStorage: browser.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const url = new URL(input, browser.location.href);
      if (init?.method === 'POST' && url.pathname.endsWith('/retry')) {
        retried.push(url.pathname);
        return Response.json({ node: machine({}) });
      }
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { MachineRow } = await import('./MachineRow');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const button = (text: string) => [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
  let pairedAgain = 0;
  let setup = 0;
  const savedWindow = () => ({
    label: 'Workshop', address: 'relay://server-test', isDefault: false, isCurrent: false, status: { reach: 'online' as const, text: 'Connected' },
    switchTo: () => undefined, openWindow: () => undefined, setDefault: () => undefined, edit: () => undefined, remove: async () => undefined,
  });
  const render = (
    value: Machine,
    account?: { siteUrl: string; hasKeys: boolean } | null,
    windowRow?: Pick<ComponentProps<typeof MachineRow>, 'controls' | 'listedOnOtherServer'>,
  ) => act(async () => root.render(
    <I18nProvider><MachineRow machine={value} controls={value.linked ? [] : [savedWindow()]} account={account} onSetUpAccount={() => { setup += 1; }} onChange={() => undefined} onPairAgain={() => { pairedAgain += 1; }} {...windowRow} /></I18nProvider>,
  ));
  try {
    const recent = new Date().toISOString();
    await render(machine({}));
    expect(host.textContent).toContain('Unknown');
    await render(machine({ activity: { kind: 'disk', bytes: 2 * 1024 ** 3 } }));
    expect(host.textContent).toContain('Low disk: 2 GB free');
    await render(machine({ activity: { kind: 'busy' } }));
    expect(host.textContent).toContain('Busy');
    await render(machine({
      activity: { kind: 'idle' },
      projects: [{ directory: '/home/me/app', name: 'app', identity: 'github.com/acme/app', defaultBranch: 'main', worktrees: [] }],
      satellite: [{ identity: 'github.com/acme/app', files: [], state: 'ready', directory: '/home/me/app', fetchedAt: recent, error: null }],
    }));
    expect(host.textContent).toContain('Over SSH · 2.9.0');
    expect(host.textContent).toContain('Idle');
    expect(host.textContent).not.toContain('up to');
    expect(host.textContent).toContain('1 project ready');
    const expander = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes('Workshop'));
    await act(async () => expander?.click());
    expect(host.textContent).not.toContain('No projects on this machine');
    expect(host.querySelectorAll('[title="github.com/acme/app"]')).toHaveLength(1);
    expect(button('Stop keeping')).toBeDefined();

    await render(machine({ reach: 'unreachable', route: null, errorCode: 'node_unreachable', error: 'connect ECONNREFUSED' }));
    expect(host.textContent).toContain("Can't reach Workshop. OpenChamber reconnects when it's back.");
    await act(async () => button('Check again')?.click());
    expect(retried).toEqual(['/api/openchamber/nodes/0123456789ab/retry']);

    await render(machine({ reach: 'refused', route: null, errorCode: 'node_refused', error: 'The machine no longer accepts the hub\'s token' }));
    expect(host.textContent).toContain('Workshop revoked this connection');
    await act(async () => button('Pair again')?.click());
    expect(pairedAgain).toBe(1);

    await render(machine({ source: 'account', reach: 'refused', route: null, errorCode: 'node_refused' }));
    expect(host.textContent).toContain('Workshop no longer lets this computer in through your account.');
    expect(host.textContent).not.toContain('Workshop revoked this connection');
    expect(button('Pair again')).toBeUndefined();
    await act(async () => button('Retry')?.click());
    expect(retried).toEqual(['/api/openchamber/nodes/0123456789ab/retry', '/api/openchamber/nodes/0123456789ab/retry']);

    await render(machine({ source: 'account', reach: 'refused', route: null, errorCode: 'server_mismatch' }));
    expect(host.textContent).not.toContain('Workshop no longer lets this computer in through your account.');
    expect(button('Pair again')).toBeUndefined();
    await render(machine({}), null);
    expect(host.textContent).toContain('Not in your account');
    await act(async () => button('Add to your account')?.click());
    expect(setup).toBe(1);
    await render(machine({ reach: 'unreachable' }), { siteUrl: 'https://account.example', hasKeys: true });
    expect(host.textContent).not.toContain('Not in your account');
    expect(button('Add to your account')).toBeUndefined();
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Actions for Workshop"]')?.click());
    expect(document.body.textContent).toContain('In your account · Can read your synced data');
    expect([...document.querySelectorAll('[role="menuitem"]')].some((item) => item.textContent === 'Remove from your account…')).toBe(true);
    expect(document.body.textContent).toContain('Show in sidebar');
    expect(document.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.getAttribute('aria-checked')).toBe('true');
    await act(async () => browser.document.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));

    await render(machine({ linked: false, reach: 'unreachable', errorCode: 'account_access_revoked', error: 'Account access was revoked on this computer' }));
    expect(host.textContent).toContain("Workshop revoked this computer's access. To connect again, create a new link on Workshop.");
    expect(host.querySelector('[aria-label="Connected"]')).not.toBeNull();

    const currentWindow = { ...savedWindow(), isCurrent: true, isDefault: true };
    const refusedSelfLink = machine({ linked: false, reach: 'unreachable', errorCode: 'own_server' });
    const selfLinkError = "This is the machine you're already using.";
    const listedOnOtherServer = 'Workshop';

    await render(refusedSelfLink, undefined, {
      listedOnOtherServer,
      controls: [{ ...savedWindow(), address: 'http://localhost:3000', status: null }, currentWindow],
    });
    expect(host.textContent).toContain('Current');
    expect(host.textContent).toContain('Default');
    expect(host.querySelector('[aria-label="Connected"]')).not.toBeNull();
    expect(host.textContent).not.toContain(selfLinkError);

    await render(refusedSelfLink, undefined, {
      listedOnOtherServer,
      controls: [{ ...currentWindow, status: { reach: 'unreachable', text: 'Unreachable' } }],
    });
    expect(host.querySelector('[aria-label="Unreachable"]')).not.toBeNull();
    expect(host.textContent).not.toContain(selfLinkError);

    await render(refusedSelfLink, undefined, { listedOnOtherServer, controls: [savedWindow()] });
    expect(host.querySelector('[aria-label="Not reachable"]')).not.toBeNull();
    expect(host.textContent).toContain(selfLinkError);

    const unreachableMachine = machine({ linked: false, reach: 'unreachable', errorCode: 'node_unreachable' });
    await render(unreachableMachine, undefined, { listedOnOtherServer, controls: [currentWindow] });
    expect(host.querySelector('[aria-label="Not reachable"]')).not.toBeNull();
    expect(host.textContent).toContain("Couldn't reach the machine.");
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
