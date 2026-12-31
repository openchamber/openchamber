import { expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import { act } from 'react';

import type { TrackerAPI, TrackerAuthStatus, TrackerItem } from '@/lib/api/types';

const DIRECTORY = '/workspace/mini-chat-trackers';
const SESSION_ID = 'ses_mini_trackers';
const SITE_A = 'https://a.example.com';
const SITE_B = 'https://b.example.com';
const URL_A = `${SITE_A}/browse/PROJ-1`;
const URL_B = `${SITE_B}/browse/OPS-2`;

class EventSourceFixture {
  static CLOSED = 2;
  static instances: EventSourceFixture[] = [];
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) { EventSourceFixture.instances.push(this); }
  addEventListener() {}
  removeEventListener() {}
  close() { this.readyState = EventSourceFixture.CLOSED; }
  emit(type: string) { this.onmessage?.({ data: JSON.stringify({ type, properties: {} }) }); }
}

const browser = new Window({ url: `http://localhost/?mode=session&sessionId=${SESSION_ID}&directory=${encodeURIComponent(DIRECTORY)}` });
browser.document.write('<!DOCTYPE html><html><body></body></html>');
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, location: browser.location,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  ...Object.fromEntries(([
    'Window', 'Node', 'Text', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement',
    'HTMLFormElement', 'Range', 'Selection', 'DocumentFragment', 'Event', 'KeyboardEvent',
    'MouseEvent', 'ClipboardEvent', 'DataTransfer', 'FocusEvent', 'InputEvent', 'CustomEvent', 'MutationObserver',
    'ResizeObserver', 'IntersectionObserver', 'HTMLDivElement', 'HTMLSpanElement',
    'SVGElement', 'ShadowRoot', 'CSSStyleSheet', 'DOMParser',
  ] satisfies (keyof Window)[]).map((name) => [name, browser[name]])),
  matchMedia: browser.matchMedia.bind(browser), getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  customElements: browser.customElements, EventSource: EventSourceFixture, IS_REACT_ACT_ENVIRONMENT: true,
});
plugin({
  name: 'mini-chat-trackers-vite-modules',
  setup(build) {
    build.onLoad({ filter: /useProviderLogo\.ts$/ }, ({ path }) => {
      const directory = resolve(dirname(path), '../assets/provider-logos');
      const logos = Object.fromEntries(readdirSync(directory).filter((name) => name.endsWith('.svg')).map((name) => [
        `../assets/provider-logos/${name}`, pathToFileURL(resolve(directory, name)).href,
      ]));
      return { contents: readFileSync(path, 'utf8').replace(/import\.meta\.glob<string>\([\s\S]*?\);/, `${JSON.stringify(logos)};`), loader: 'ts' };
    });
  },
});
spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
  const path = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost/').pathname;
  if (path === '/api/openchamber/enterprise-policy') return Response.json({ enterpriseMode: true, source: 'policy-file', organization: null, policyError: null, relayBlocked: true });
  if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
  return new Promise<Response>(() => undefined);
});

const { createRoot } = await import('react-dom/client');
const { EditorView } = await import('@codemirror/view');
const { ElectronMiniChatApp } = await import('./ElectronMiniChatApp');
const { createWebAPIs } = await import('../../browser/src/api/index');
const { I18nProvider } = await import('@/lib/i18n');
const { nextPaint } = await import('@/lib/timing/nextPaint');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { ThemeProvider } = await import('@/components/providers/ThemeProvider');
const { unknownTrackerDescriptor } = await import('@/lib/trackers/descriptor');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useEnterprisePolicyStore } = await import('@/stores/useEnterprisePolicyStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useTrackerAuthStore } = await import('@/stores/useTrackerAuthStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');

const trackerItem = (identifier: string, site: string): TrackerItem => ({
  provider: 'ext-jira', id: identifier, identifier, title: `Summary ${identifier}`, url: `${site}/browse/${identifier}`, instance: site,
  state: { id: 'open', name: 'To Do', category: 'todo' }, assignee: null, container: { id: 'proj', key: 'PROJ', name: 'Project' },
  priority: 'none', labels: [], description: `Body of ${identifier}`, comments: [],
});

test('Mini Chat reads the enterprise policy of its server', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <I18nProvider><ThemeSystemProvider><ThemeProvider>
        <ElectronMiniChatApp apis={createWebAPIs()} />
      </ThemeProvider></ThemeSystemProvider></I18nProvider>,
    ));
    expect(useEnterprisePolicyStore.getState()).toMatchObject({ status: 'known', relayBlocked: true });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    useEnterprisePolicyStore.getState().resetForRuntime();
  }
});

test('a tracker site disconnected in the main window leaves the Mini Chat composer and its next message', async () => {
  let sites = [SITE_A, SITE_B];
  const unexpected = () => Promise.reject(new Error('Unexpected tracker call'));
  const base = unknownTrackerDescriptor('ext-jira');
  const trackers: TrackerAPI = {
    providers: async () => [{
      ...base, name: 'Jira', capabilities: { ...base.capabilities, multipleAccounts: true }, identifierPattern: '^[A-Z]+-\\d+$',
      urlPatterns: sites.map((site) => ({ host: new URL(site).hostname, origin: site, path: '^/browse/([A-Z]+-\\d+)$' })),
    }],
    authStatus: async (): Promise<TrackerAuthStatus> => {
      const accounts = sites.map((instance) => ({ id: `${instance}:me`, name: 'Me', instance, current: instance === SITE_B }));
      return { connected: true, account: accounts.find((account) => account.current) ?? null, accounts };
    },
    get: async (_provider, itemId, instance) => ({ connected: true, item: trackerItem(itemId, instance ?? '') }),
    authStart: unexpected, authCancel: unexpected, authConnectToken: unexpected, authSaveOAuthClient: unexpected, authDisconnect: unexpected, authActivate: unexpected,
    list: unexpected, refreshListReads: unexpected, refreshItemReads: unexpected, states: unexpected, savedFilters: unexpected, updateState: unexpected,
    commentCreate: unexpected, mappingGet: unexpected, mappingSet: unexpected, sessionStatusPost: unexpected, preferencesGet: unexpected, preferencesSet: unexpected,
  };
  const sent: string[] = [];
  const originalSend = useSessionUIStore.getState().sendMessage;
  useSessionUIStore.setState({ sendMessage: async (_text, _provider, _model, _agent, _files, _mention, parts) => {
    sent.push((parts ?? []).map((part) => part.text).join('\n'));
  } });
  useProjectsStore.setState({ projects: [{ id: 'project', path: DIRECTORY }], activeProjectId: 'project' });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <I18nProvider><ThemeSystemProvider><ThemeProvider>
        <ElectronMiniChatApp apis={{ ...createWebAPIs(), trackers }} />
      </ThemeProvider></ThemeSystemProvider></I18nProvider>,
    ));
    await act(async () => {
      useConfigStore.setState({ currentProviderId: 'provider', currentModelId: 'model', isConnected: true, hasEverConnected: true });
      useSessionUIStore.getState().setCurrentSession(SESSION_ID, DIRECTORY);
    });
    // Connecting alone reads the trackers, before the event stream says anything.
    expect(useTrackerAuthStore.getState().entries['ext-jira']?.status?.accounts).toHaveLength(2);

    const content = host.querySelector<HTMLElement>('.cm-content');
    const view = content ? EditorView.findFromDOM(content) : null;
    const form = content?.closest('form');
    if (!content || !view || !form) throw new Error('Missing composer');
    const prompt = `Compare ${URL_A} with ${URL_B} please`;
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', prompt);
    await act(async () => {
      content.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      if (!view.state.doc.toString().includes(URL_A)) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: prompt }, userEvent: 'input.paste' });
      }
    });
    expect(content.textContent).not.toContain(URL_A);
    expect(content.textContent).not.toContain(URL_B);

    sites = [SITE_B];
    await act(async () => {
      for (const source of EventSourceFixture.instances) source.emit('openchamber:tracker-providers-changed');
    });
    expect(content.textContent).toContain(URL_A);
    expect(content.textContent).not.toContain(URL_B);

    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await nextPaint(); });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Body of OPS-2');
    expect(sent[0]).not.toContain('Body of PROJ-1');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    useSessionUIStore.setState({ sendMessage: originalSend });
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    await browser.happyDOM.close();
  }
});
