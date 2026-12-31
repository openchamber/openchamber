import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import '@/stores/useDirectoryStore';
import type { Machine, SatelliteProject } from '@/lib/locations/nodes-api';

test('shows each kept project with its state, asks to sign in on the machine, and stops keeping a project', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const now = Date.now();
  const recent = new Date(now - 10 * 60_000).toISOString();
  const old = new Date(now - 2 * 60 * 60_000).toISOString();
  const satellite: SatelliteProject[] = [
    { identity: 'github.com/acme/app', files: ['.env'], state: 'ready', directory: '/home/me/projects/app', fetchedAt: recent, error: null },
    { identity: 'github.com/acme/site', files: [], state: 'ready', directory: '/home/me/projects/site', fetchedAt: old, error: null },
    { identity: 'gitlab.com/acme/private', files: [], state: 'needs_sign_in', directory: null, fetchedAt: null, error: 'Permission denied (publickey).' },
    { identity: 'example.com/acme/broken', files: [], state: 'failed', directory: null, fetchedAt: null, error: 'Could not resolve host: example.com' },
    { identity: 'example.com/acme/files', files: ['config/.env'], state: 'files_refused', directory: '/home/me/projects/files', fetchedAt: recent, error: null, refusedFiles: [{ path: 'config/.env', reason: 'The machine did not confirm writing this file' }] },
  ];
  const machine: Machine = {
    id: '0123456789ab', linked: true, removal: null, name: 'Workshop', serverId: 'server-test', source: 'pairing',
    routes: [{ kind: 'direct', label: '192.168.1.20:3002', url: 'http://192.168.1.20:3002' }],
    auto: true, agents: true, showInSidebar: true, addedAt: '2026-01-01T00:00:00Z', lastSeenAt: null, last: null, reach: 'online', route: 'direct',
    error: null, errorCode: null, slots: null, projects: [], satellite, checkedAt: null,
  };
  const deletions: string[] = [];
  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    Element: browser.Element,
    Node: browser.Node,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver,
    ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    localStorage: browser.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const url = new URL(input, browser.location.href);
      if (init?.method === 'DELETE' && url.pathname === '/api/openchamber/nodes/0123456789ab/satellite') {
        deletions.push(url.searchParams.get('identity') ?? '');
        return Response.json({ satellite: satellite.map((project) => project.identity === 'github.com/acme/app' ? { ...project, state: 'removing' } : project) });
      }
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { SatelliteProjects } = await import('./SatelliteProjects');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let current = machine;
  const onChange = (_id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => {
    current = change(current) ?? current;
  };
  try {
    await act(async () => root.render(<I18nProvider><SatelliteProjects machine={{ ...machine, satellite: [...satellite, ...satellite.slice(0, 1)] }} onChange={onChange} /></I18nProvider>));
    const rowOf = (identity: string) => host.querySelector(`[title="${identity}"]`)?.closest('.flex.items-start');
    expect(rowOf('github.com/acme/app')?.textContent).toContain('Ready');
    expect(rowOf('github.com/acme/app')?.textContent).toContain('.env');
    expect(rowOf('github.com/acme/site')?.textContent).toContain('Not fetched for an hour');
    expect(rowOf('gitlab.com/acme/private')?.textContent).toContain('Needs sign-in');
    expect(rowOf('gitlab.com/acme/private')?.textContent).toContain('Sign in to gitlab.com on Workshop');
    expect(rowOf('gitlab.com/acme/private')?.textContent).toContain('Open in a new tab');
    expect(rowOf('example.com/acme/broken')?.textContent).toContain('Could not resolve host: example.com');
    expect(rowOf('example.com/acme/files')?.textContent).toContain('Files not delivered');
    expect(rowOf('example.com/acme/files')?.textContent).toContain('config/.env: The machine did not confirm writing this file');
    expect(host.textContent).not.toContain('Keep a project ready');
    expect(host.querySelectorAll('[title="github.com/acme/app"]')).toHaveLength(1);
    expect(host.querySelector('input,select,[role="switch"]')).toBeNull();

    const remove = host.querySelector<HTMLButtonElement>('button[aria-label="Stop keeping github.com/acme/app ready"]');
    if (!remove) throw new Error('Missing remove button');
    expect(remove.textContent).toBe('Stop keeping');
    await act(async () => remove.click());
    expect(deletions).toEqual(['github.com/acme/app']);
    expect(current.satellite[0]?.state).toBe('removing');

    await act(async () => root.render(<I18nProvider><SatelliteProjects machine={{ ...current, reach: 'unreachable' }} onChange={onChange} /></I18nProvider>));
    expect(host.textContent).not.toContain('Keep a project ready');
    expect(rowOf('github.com/acme/app')?.textContent).toContain('Removing');
    expect(remove.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
