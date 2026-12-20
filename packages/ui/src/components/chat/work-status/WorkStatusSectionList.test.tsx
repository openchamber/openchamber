import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import type { GuestStatusView } from '@openchamber/sdk';

import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import type { InstalledGuest } from '@/lib/guests/types';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import { WORK_STATUS_SECTION_IDS, extensionSectionId, sanitizeWorkStatusSectionOrder } from './sections';
import { WorkStatusSectionList } from './WorkStatusSectionList';
import type { WorkStatusSectionLayout } from './useWorkStatusSectionLayout';

// SAFETY: with the repository section hidden, the section list reads no runtime API beyond these fields.
const runtimeAPIs = { runtime: { platform: 'web', isDesktop: false, isVSCode: false }, git: {}, sourceControl: {} } as RuntimeAPIs;

const sdk = OpenCode.make({ baseUrl: 'http://sync.test', fetch: async (request) => {
  const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
  if (path.endsWith('/shell')) return Response.json({ location: { directory: null }, data: [] });
  if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  if (path.endsWith('/location')) return Response.json({ directory: '/repo', project: { id: 'project', directory: '/repo', canonical: '/repo' } });
  return Response.json(path.endsWith('/session/active') ? {} : { data: [] });
} });

const viewFor = (session: string): GuestStatusView => ({
  rows: [{ kind: 'line', id: 'owner', label: `Rows of ${session}`, value: session }],
  controls: [{ kind: 'button', id: 'refresh', label: `Refresh ${session}` }],
});

const flush = async () => {
  for (let round = 0; round < 20; round += 1) await act(async () => { await Promise.resolve(); });
};

const until = async (label: string, condition: () => boolean) => {
  for (let round = 0; round < 200; round += 1) {
    if (condition()) return;
    await act(async () => { await Promise.resolve(); });
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const holdResponse = () => {
  let resolve: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((answer) => { resolve = answer; });
  return { promise, resolve };
};

test('a source section stays through the closing fade and resets at once on a session switch in the same directory', async () => {
  const dom = new Window({ url: 'http://status.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element,
    Node: dom.Node, Event: dom.Event, MutationObserver: dom.MutationObserver, getComputedStyle: dom.getComputedStyle.bind(dom),
    localStorage: dom.localStorage, PointerEvent: dom.PointerEvent, MouseEvent: dom.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const previousResolver = getRuntimeUrlResolver();
  configureRuntimeUrlResolver({ apiBaseUrl: 'http://status.test' });
  const previousExpanded = useUIStore.getState().workStatusExpandedSections;
  useUIStore.setState({ workStatusExpandedSections: {} });

  const held = new Map<string, ReturnType<typeof holdResponse>>();
  const reads: string[] = [];
  const historyReads = spyOn(opencodeClient, 'getSessionMessages').mockResolvedValue({ items: [], cursor: {} });
  const inboxReads = spyOn(opencodeClient, 'getSessionInbox').mockResolvedValue([]);
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.includes('/api/session-warming')) return Response.json({ revision: 1, enabled: false, minutes: 60, sessions: [] });
    if (!target.includes('/api/guests/monitor/service/request')) return Response.json({});
    const request = JSON.parse(String(init?.body ?? (input instanceof Request ? await input.text() : '{}')));
    const session = String(request.query?.sessionId ?? '');
    if (request.method === 'POST') {
      const action = holdResponse();
      held.set(`action:${session}`, action);
      return action.promise;
    }
    reads.push(session);
    const pending = held.get(`read:${session}`);
    if (pending) return pending.promise;
    return Response.json({ status: 200, body: JSON.stringify(viewFor(session)) });
  });

  const guest: InstalledGuest = {
    id: 'monitor', name: 'Monitor', icon: 'git-commit', statusTitle: 'Monitor',
    statusSource: { path: '/status', interval: 60_000 },
    capabilities: { requested: [], granted: [] },
    service: { runtime: 'host', granted: true },
  };
  const id = extensionSectionId(guest.id);
  const layout: WorkStatusSectionLayout = {
    extensionSections: { ids: [id], byId: new Map([[id, guest]]) },
    sectionOrder: sanitizeWorkStatusSectionOrder([id, 'openDecisions']),
    hiddenSections: WORK_STATUS_SECTION_IDS.filter((section: string) => section !== 'openDecisions'),
    allSectionsHidden: false,
  };

  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const renderList = (sessionId: string, visible: boolean) => act(async () => root.render(
    <I18nProvider><RuntimeAPIContext.Provider value={runtimeAPIs}><SyncProvider sdk={sdk} directory="/repo">
      <WorkStatusSectionList sessionId={sessionId} directory="/repo" repositoryEnabled={false} layout={layout} visible={visible} />
    </SyncProvider></RuntimeAPIContext.Provider></I18nProvider>,
  ));
  const headerControl = (label: string) => Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes(label)) ?? null;

  try {
    await renderList('ses_a', true);
    await until('the first read', () => Boolean(container.textContent?.includes('Rows of ses_a')) && headerControl('Refresh ses_a') !== null);
    expect(reads).toEqual(['ses_a']);

    // Closing keeps the section in the panel's closing content until the fade ends.
    await renderList('ses_a', false);
    await flush();
    expect(container.querySelector('[data-guest-status-body="monitor"]')).not.toBeNull();
    expect(container.textContent).toContain('Rows of ses_a');
    expect(reads).toEqual(['ses_a']);

    await renderList('ses_a', true);
    await flush();
    expect(container.textContent).toContain('Rows of ses_a');
    expect(historyReads).not.toHaveBeenCalled();
    expect(inboxReads).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Open decisions');

    // An action for the old session is still pending while the user switches sessions.
    const refresh = headerControl('Refresh ses_a');
    if (!refresh) throw new Error('No header control');
    await act(async () => refresh.click());
    await until('the old action', () => held.has('action:ses_a'));

    const nextRead = holdResponse();
    held.set('read:ses_b', nextRead);
    await renderList('ses_b', true);
    expect(container.textContent).not.toContain('Rows of ses_a');
    expect(headerControl('Refresh ses_a')).toBeNull();
    await until('the new read', () => reads.length === 2);
    expect(reads).toEqual(['ses_a', 'ses_b']);

    await act(async () => held.get('action:ses_a')?.resolve(Response.json({ status: 204, body: '' })));
    await flush();
    expect(reads).toEqual(['ses_a', 'ses_b']);
    expect(container.textContent).not.toContain('Rows of ses_a');

    await act(async () => nextRead.resolve(Response.json({ status: 200, body: JSON.stringify(viewFor('ses_b')) })));
    await until('the new rows', () => Boolean(container.textContent?.includes('Rows of ses_b')) && headerControl('Refresh ses_b') !== null);
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    historyReads.mockRestore();
    inboxReads.mockRestore();
    setRuntimeUrlResolver(previousResolver);
    useUIStore.setState({ workStatusExpandedSections: previousExpanded });
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
