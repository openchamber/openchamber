import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import '@/stores/useDirectoryStore';

test('shows the computed slot count and keeps an enrollment failure in the add dialog until retry succeeds', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const node = {
    id: 'node-test',
    name: 'Workshop',
    serverId: 'server-test',
    source: 'pairing',
    routes: [{ kind: 'direct', label: '192.168.1.20:3002', url: 'http://192.168.1.20:3002' }],
    auto: false,
    addedAt: '2026-01-01T00:00:00Z',
    lastSeenAt: null,
    last: { version: '2.0.0', platform: 'linux', capabilities: [] },
    reach: 'online',
    route: 'direct',
    error: null,
    slots: { total: 4, busy: 1, free: 3 },
    projects: [{ directory: '/test', name: 'Tools', identity: 'example.com/team/tools', defaultBranch: 'main', worktrees: [] }],
    checkedAt: null,
  };
  let additions = 0;
  const fetchSettings = async (input: string, init?: RequestInit) => {
    const path = new URL(input, browser.location.href).pathname;
    if (path === '/api/config/settings') return Response.json({});
    if (path === '/api/openchamber/node/status') return Response.json({ slots: { total: 4, busy: 1, free: 3 } });
    if (path === '/api/openchamber/nodes' && init?.method === 'POST') {
      expect(init.body).toBe(JSON.stringify({ method: 'pairing', link: 'workshop-link' }));
      additions += 1;
      if (additions > 1) return Response.json({ node, updated: false }, { status: 201 });
      return Response.json({ error: 'The other computer did not answer', code: 'node_unreachable' }, { status: 503 });
    }
    if (path === '/api/openchamber/nodes') return Response.json({ nodes: additions > 1 ? [node] : [] });
    return Response.json({}, { status: 404 });
  };
  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    FormData: browser.FormData,
    localStorage: browser.localStorage,
    MutationObserver: browser.MutationObserver,
    ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: fetchSettings,
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { MachinesPage } = await import('./MachinesPage');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
    if (!button) throw new Error(`Missing button: ${label}`);
    await act(async () => button.click());
  };
  try {
    await act(async () => root.render(<I18nProvider><MachinesPage /></I18nProvider>));
    expect(host.textContent).toContain('No machines yet.');
    expect(host.querySelector<HTMLInputElement>('input[aria-label="Agent slots"]')?.value).toBe('4');

    await click('Add machine');
    const link = document.querySelector<HTMLTextAreaElement>('textarea[name="link"]');
    if (!link) throw new Error('Missing pairing link field');
    link.value = 'workshop-link';
    await click('Add');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('The other computer did not answer');
    await click('Add');
    expect(host.textContent).toContain('Workshop');
    expect(host.textContent).toContain('3 of 4 slots free');
    const row = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes('Workshop'));
    if (!row) throw new Error('Missing project expander');
    await act(async () => row.click());
    expect(host.textContent).toContain('example.com/team/tools');
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
