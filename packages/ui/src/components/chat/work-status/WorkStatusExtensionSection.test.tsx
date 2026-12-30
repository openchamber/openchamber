import { expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { hostMessageSchema } from '@openchamber/sdk/schemas';
import type { GuestMessage, GuestStatusView, HostMessage } from '@openchamber/sdk';
import { z } from 'zod';

import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import { I18nProvider, useI18nStore } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { useGuestsStore } from '@/lib/guests/store';
import type { MachineGuest } from '@/lib/guests/machine-store';
import type { InstalledGuest } from '@/lib/guests/types';
import { SyncProvider } from '@/sync/sync-context';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { WorkStatusExtensionSection } from './WorkStatusExtensionSection';
import { PresenceContext } from './presenceContext';

const NODE = 'a1b2c3d4e5f6';

// The entry a guest frame loads: the src of the iframe inside its sandboxed shell.
const shellEntry = (frame: HTMLIFrameElement) => new window.DOMParser().parseFromString(frame.srcdoc, 'text/html').querySelector('iframe')?.getAttribute('src') ?? '';

test('a status frame keeps subscriptions and storage alive while project changes retire only its controls', async () => {
  const dom = new Window({ url: 'http://guest.test', settings: { disableIframePageLoading: true } });
  const iframeWindows = new Map<HTMLIFrameElement, Window>();
  const iframeMessages = new Map<HTMLIFrameElement, HostMessage[]>();
  const iframePosts: Array<ReturnType<typeof spyOn>> = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, getComputedStyle: dom.getComputedStyle.bind(dom), Event: dom.Event, MessageEvent: dom.MessageEvent,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, DocumentFragment: dom.DocumentFragment,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  let resolveStorage: ((response: Response) => void) | null = null;
  const storageResponse = new Promise<Response>((resolve) => { resolveStorage = resolve; });
  let resolveChildService: ((response: Response) => void) | null = null;
  const childServiceResponse = new Promise<Response>((resolve) => { resolveChildService = resolve; });
  let childServiceCalls = 0;
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.includes('/api/guests/git-graph/storage')) return storageResponse;
    if (target.includes('/api/guests/git-graph/service/request')) {
      childServiceCalls++;
      return childServiceResponse;
    }
    if (target.includes('/frame-grant')) return Response.json({ grant: 'grant-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/auth/url-token')) return Response.json({ token: 'scoped-test', expiresAt: Date.now() + 60_000 });
    if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    if (target.includes('/session/active')) return Response.json({ data: {} });
    if (new URL(target).pathname.endsWith('/shell')) return Response.json({ location: { directory: null }, data: [] });
    if (target.includes('/location')) return Response.json({ directory: '/visible', project: { id: 'project', directory: '/visible', canonical: '/visible' } });
    if (target.includes('/fs/home')) return Response.json({ home: '/home/test' });
    if (target.includes('/config')) return Response.json([]);
    if (target.includes('/project')) return Response.json([]);
    if (target.includes('/vcs')) return Response.json({ data: { branch: { current: 'main', default: 'main' } } });
    return Response.json({ data: [], cursor: {} });
  });
  const sdk = OpenCode.make({ baseUrl: 'http://sync.test', fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/shell')) return Response.json({ location: { directory: null }, data: [] });
    if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    const body = path.endsWith('/location')
      ? { directory: '/visible', project: { id: 'project', directory: '/visible', canonical: '/visible' } }
      : path.endsWith('/session/active') ? {} : { data: [] };
    return Response.json(body);
  } });
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
    reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
    themeMode: 'light', setThemeMode: () => {},
    lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
  };
  let activeThemeContext = themeContext;
  const guest: InstalledGuest = {
    id: 'git-graph', name: 'Git graph', icon: 'git-commit', statusEntry: 'status/index.html', statusTitle: 'Recent commits', statusHeight: 140,
    storageId: '11111111-1111-4111-8111-111111111111', origins: ['https://first.example'],
    capabilities: { requested: ['sessions', 'origins'], granted: ['sessions', 'origins'] },
    service: { runtime: 'host', granted: true },
  };
  const previousRuntimeUrlResolver = getRuntimeUrlResolver();
  configureRuntimeUrlResolver({ apiBaseUrl: 'http://sync.test' });
  opencodeClient.reconnectToRuntimeBaseUrl();
  const runtimeKey = getRuntimeKey();
  const previousProjects = useProjectsStore.getState();
  useProjectsStore.setState({
    hasServerSnapshot: true,
    serverSnapshotFailed: false,
    projects: [{ id: 'visible', path: '/visible', label: 'Visible', addedAt: 1 }],
    activeProjectId: 'visible',
  });
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([guest], runtimeKey);
  useUIStore.setState({ workStatusExpandedSections: {} });
  const contentWindowDescriptor = Object.getOwnPropertyDescriptor(dom.HTMLIFrameElement.prototype, 'contentWindow');
  const indexedDBDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {} });
  Object.defineProperty(dom.HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get(this: HTMLIFrameElement) {
      let frameWindow = iframeWindows.get(this);
      if (!frameWindow) {
        frameWindow = new Window();
        iframeWindows.set(this, frameWindow);
        const frameMessages: HostMessage[] = [];
        iframeMessages.set(this, frameMessages);
        iframePosts.push(spyOn(frameWindow, 'postMessage').mockImplementation((data) => {
          frameMessages.push(hostMessageSchema.parse(data));
        }));
      }
      return frameWindow;
    },
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const renderSection = (directory: string) => (
    <I18nProvider><ThemeSystemContext.Provider value={activeThemeContext}>
      <SyncProvider sdk={sdk} directory={directory}><WorkStatusExtensionSection guest={guest} directory={directory} sessionId={null} /></SyncProvider>
    </ThemeSystemContext.Provider></I18nProvider>
  );
  try {
    await act(async () => root.render(renderSection('/visible')));
    for (let attempt = 0; attempt < 100 && !container.querySelector('iframe'); attempt++) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    }
    const frame = container.querySelector<HTMLIFrameElement>('iframe');
    if (!frame) throw new Error('Status frame did not mount');
    expect(container.textContent).toContain('Recent commits');
    expect(shellEntry(frame)).toContain('/api/guest-files/grant-test/status/index.html');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    const box = frame.parentElement;
    if (!box) throw new Error('Frame box missing');
    expect(box.style.height).toBe('140px');

    const source = frame.contentWindow;
    if (!source) throw new Error('Guest window is missing');
    const messages = iframeMessages.get(frame);
    if (!messages) throw new Error('Guest message collector is missing');
    const send = (message: GuestMessage) => window.dispatchEvent(new MessageEvent('message', { source, data: message }));
    const projectSnapshots = () => messages.flatMap((message) => (
      message.type === 'workspace' && message.payload.subscriptionId === 'projects' && message.payload.snapshot.kind === 'projects'
        ? [message.payload.snapshot]
        : []
    ));
    await act(async () => { send({ channel: 'openchamber.sdk', v: 1, type: 'hello' }); });
    expect(messages.find((message) => message.type === 'ready')).toMatchObject({
      payload: {
        surface: 'status', item: null,
        features: { deviceStorage: true, statusControls: true, statusSummary: true },
        theme: { tokens: { syntaxKeyword: theme.colors.syntax.base.keyword, syntaxString: theme.colors.syntax.base.string } },
      },
    });

    // Opening a preview must create a separately-addressable sandbox. A shared
    // contentWindow would let an old child impersonate its owner.
    Object.defineProperties(frame, {
      clientWidth: { configurable: true, value: 300 },
      clientHeight: { configurable: true, value: 140 },
    });
    spyOn(frame, 'getBoundingClientRect').mockReturnValue(new dom.DOMRect(20, 30, 300, 140));
    // Happy DOM has no hit testing. Supply the browser's owner-frame hover state.
    const matches = frame.matches.bind(frame);
    Object.defineProperty(frame, 'matches', { configurable: true, value: (selector: string) => selector === ':hover' || matches(selector) });
    await act(async () => {
      send({
        channel: 'openchamber.sdk', v: 1, type: 'popover-open', id: 'unfocused-request',
        payload: { id: 'unfocused', anchor: { x: 12, y: 12, width: 24, height: 20 }, width: 240, height: 120, focus: true, data: null },
      });
    });
    expect(document.querySelector('[data-guest-popover-overlay]')).toBeNull();
    expect(messages.find((message) => message.type === 'result' && message.id === 'unfocused-request')).toMatchObject({ ok: false });
    await act(async () => {
      send({
        channel: 'openchamber.sdk', v: 1, type: 'popover-open', id: 'open-preview',
        payload: { id: 'preview-1', anchor: { x: 12, y: 12, width: 24, height: 20 }, width: 240, height: 120, data: { sha: 'abc123' } },
      });
      await Promise.resolve();
    });
    const popover = document.querySelector<HTMLElement>('[data-guest-popover-overlay]');
    const child = popover?.querySelector<HTMLIFrameElement>('iframe');
    if (!popover || !child || !child.contentWindow) throw new Error('Popover frame did not mount');
    const childSource = child.contentWindow;
    const childMessages = iframeMessages.get(child);
    if (!childMessages) throw new Error('Popover message collector is missing');
    expect(childSource).not.toBe(source);
    expect(shellEntry(child)).toContain('/api/guest-files/grant-test/status/index.html');
    expect(child.getAttribute('sandbox')).toBe('allow-scripts');

    // Pointer previews do not steal the owner's focus when their child loads.
    await act(async () => child.dispatchEvent(new Event('load')));
    expect(document.activeElement).not.toBe(child);
    const sendChild = (message: GuestMessage) => window.dispatchEvent(new MessageEvent('message', { source: childSource, data: message }));
    await act(async () => { sendChild({ channel: 'openchamber.sdk', v: 1, type: 'hello' }); });
    expect(childMessages.find((message) => message.type === 'ready')).toMatchObject({
      payload: { surface: 'popover', directory: '/visible', popover: { id: 'preview-1', data: { sha: 'abc123' } } },
    });

    await act(async () => {
      sendChild({ channel: 'openchamber.sdk', v: 1, type: 'service-request', id: 'pending-child-service', payload: { method: 'GET', path: '/commit' } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(childServiceCalls).toBe(1);

    // A popover child has no authority to nest, and a foreign window cannot
    // address either the owner or child listener.
    await act(async () => {
      sendChild({
        channel: 'openchamber.sdk', v: 1, type: 'popover-open', id: 'nested-preview',
        payload: { id: 'nested-1', anchor: { x: 1, y: 1, width: 10, height: 10 }, width: 200, height: 80, data: {} },
      });
      sendChild({
        channel: 'openchamber.sdk', v: 1, type: 'status-summary', id: 'popover-summary',
        payload: { summary: 'Child summary', scope: 1 },
      });
      window.dispatchEvent(new MessageEvent('message', {
        source: window,
        data: { channel: 'openchamber.sdk', v: 1, type: 'popover-close', id: 'forged-close', payload: { id: 'preview-1' } },
      }));
      await Promise.resolve();
    });
    expect(document.querySelectorAll('[data-guest-popover-overlay]')).toHaveLength(1);
    expect(childMessages.find((message) => message.type === 'result' && message.id === 'nested-preview')).toMatchObject({ ok: false });
    expect(childMessages.find((message) => message.type === 'result' && message.id === 'popover-summary')).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
    const childReady = childMessages.find((message) => message.type === 'ready');
    expect(childReady?.type === 'ready' ? childReady.payload.features?.statusSummary : 'missing').toBeUndefined();

    // The popover's own resize affects only its wrapper, not the status frame.
    await act(async () => { sendChild({ channel: 'openchamber.sdk', v: 1, type: 'resize', id: 'child-height', payload: { height: 180 } }); });
    expect(popover.style.height).toBe('182px');
    expect(box.style.height).toBe('140px');
    activeThemeContext = { ...themeContext, currentTheme: getDefaultTheme(true) };
    await act(async () => root.render(renderSection('/visible')));
    expect(childServiceCalls).toBe(1);
    await act(async () => {
      resolveChildService?.(Response.json({ status: 200, body: 'commit detail' }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(childMessages.find((message) => message.type === 'result' && message.id === 'pending-child-service')).toMatchObject({
      ok: true, payload: { status: 200, body: 'commit detail' },
    });

    // `host.close()` from the child is a real guest request, not a wrapper
    // callback. It must retire this child only.
    await act(async () => { sendChild({ channel: 'openchamber.sdk', v: 1, type: 'close', id: 'close-preview' }); });
    expect(document.querySelector('[data-guest-popover-overlay]')).toBeNull();
    expect(container.querySelector('iframe')).toBe(frame);


    await act(async () => {
      send({ channel: 'openchamber.sdk', v: 1, type: 'workspace-subscribe', id: 'subscribe-1', payload: { subscriptionId: 'projects', query: { kind: 'projects' } } });
      await Promise.resolve();
    });
    expect(projectSnapshots().at(-1)?.projects.map((project) => project.id)).toEqual(['visible']);
    await act(async () => {
      useProjectsStore.setState({ projects: [
        { id: 'visible', path: '/visible', label: 'Visible', addedAt: 1 },
        { id: 'before', path: '/before', label: 'Before', addedAt: 2 },
      ] });
      await Promise.resolve();
    });
    expect(projectSnapshots().at(-1)?.projects.map((project) => project.id)).toEqual(['visible', 'before']);

    const controls: GuestMessage = {
      channel: 'openchamber.sdk', v: 1, type: 'status-controls', id: 'controls-1',
      payload: { controls: [{ kind: 'button', id: 'refresh', label: 'Refresh' }] },
    };
    await act(async () => { send(controls); await Promise.resolve(); });
    expect(container.querySelector('[data-work-status-control="refresh"]')).not.toBeNull();

    await act(async () => {
      frame.focus();
      send({
        channel: 'openchamber.sdk', v: 1, type: 'popover-open', id: 'open-focused-preview',
        payload: { id: 'preview-2', anchor: { x: 12, y: 12, width: 24, height: 20 }, width: 240, height: 120, focus: true, data: { sha: 'def456' } },
      });
      await Promise.resolve();
    });
    const focusedChild = document.querySelector<HTMLIFrameElement>('[data-guest-popover-overlay] iframe');
    if (!focusedChild?.contentWindow) throw new Error('Focused popover frame did not mount');
    const focusedChildSource = focusedChild.contentWindow;
    await act(async () => focusedChild.dispatchEvent(new Event('load')));
    expect(document.activeElement).toBe(focusedChild);

    await act(async () => {
      send({ channel: 'openchamber.sdk', v: 1, type: 'storage', id: 'storage-1', payload: { op: 'keys' } });
      await Promise.resolve();
    });
    expect(messages.some((message) => message.type === 'result' && message.id === 'storage-1')).toBe(false);

    await act(async () => root.render(renderSection('/other')));
    expect(container.querySelector('iframe')).toBe(frame);
    expect(container.querySelector('[data-work-status-control="refresh"]')).toBeNull();
    expect(document.querySelector('[data-guest-popover-overlay]')).toBeNull();
    // The retired child source cannot mutate the composer after its owner
    // changes directory. Owner subscriptions and the pending storage request
    // below remain live across this same transition.
    useInputStore.getState().setPendingInputText(null);
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        source: focusedChildSource,
        data: { channel: 'openchamber.sdk', v: 1, type: 'compose', id: 'stale-compose', payload: { text: 'stale child mutation' } },
      }));
      await Promise.resolve();
    });
    expect(useInputStore.getState().pendingInputText).toBeNull();

    await act(async () => {
      useProjectsStore.setState({ projects: [
        { id: 'visible', path: '/visible', label: 'Visible', addedAt: 1 },
        { id: 'before', path: '/before', label: 'Before', addedAt: 2 },
        { id: 'after', path: '/after', label: 'After', addedAt: 3 },
      ] });
      await Promise.resolve();
    });
    expect(projectSnapshots().at(-1)?.projects.map((project) => project.id)).toEqual(['visible', 'before', 'after']);

    await act(async () => {
      resolveStorage?.(Response.json({ storage: true, op: 'keys', keys: ['saved'] }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(messages.find((message) => message.type === 'result' && message.id === 'storage-1')).toMatchObject({
      ok: true,
      payload: { storage: true, op: 'keys', keys: ['saved'] },
    });

    await act(async () => { send({ ...controls, id: 'controls-2' }); await Promise.resolve(); });
    expect(container.querySelector('[data-work-status-control="refresh"]')).not.toBeNull();

    await act(async () => { send({ channel: 'openchamber.sdk', v: 1, type: 'resize', id: 'h-1', payload: { height: 96 } }); });
    expect(box.style.height).toBe('96px');
    await act(async () => { send({ channel: 'openchamber.sdk', v: 1, type: 'resize', id: 'h-mid', payload: { height: 400 } }); });
    expect(box.style.height).toBe('400px');
    await act(async () => { send({ channel: 'openchamber.sdk', v: 1, type: 'resize', id: 'h-2', payload: { height: 2000 } }); });
    expect(box.style.height).toBe('480px');
    expect(messages.some((message) => message.type === 'result' && message.id === 'h-2' && message.ok)).toBe(true);
    // Status-only: the catalog has no panel entry, and that must not tear the section down.
    expect(container.querySelector('iframe')).not.toBeNull();

    const header = container.querySelector<HTMLButtonElement>('button[aria-expanded]');
    if (!header) throw new Error('Section header missing');
    await act(async () => header.click());
    expect(container.querySelector('iframe')).toBeNull();
    expect(header.getAttribute('aria-describedby')).toBeNull();
    // Reopening starts at the height the page last asked for, not the manifest default.
    await act(async () => header.click());
    expect(container.querySelector('iframe')?.parentElement?.style.height).toBe('480px');

    // Changing either installation identity or approved origins replaces the
    // frame, so stale header bindings cannot address the new installation.
    let previousFrame = container.querySelector('iframe');
    const approvedOriginsGuest = { ...guest, origins: ['https://second.example'] };
    for (const nextGuest of [approvedOriginsGuest, {
      ...approvedOriginsGuest, storageId: '22222222-2222-4222-8222-222222222222',
    }]) {
      await act(async () => {
        useGuestsStore.getState().replaceCatalog([nextGuest], runtimeKey);
        await Promise.resolve();
      });
      for (let attempt = 0; attempt < 100 && container.querySelector('iframe') === previousFrame; attempt++) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      }
      const replacementFrame = container.querySelector('iframe');
      expect(replacementFrame).not.toBeNull();
      expect(replacementFrame).not.toBe(previousFrame);
      expect(container.querySelector('[data-work-status-control="refresh"]')).toBeNull();
      previousFrame = replacementFrame;
    }
    // Catalog authorization changes revoke child effects synchronously, even
    // before React has removed the old iframe from the document.
    for (const revoked of [
      { ...guest, enabled: false },
      { ...guest, capabilities: { requested: guest.capabilities.requested, granted: [] } },
      { ...guest, origins: ['https://changed.example'] },
    ]) {
      await act(async () => { useGuestsStore.getState().replaceCatalog([guest], runtimeKey); });
      for (let attempt = 0; attempt < 100 && !container.querySelector('iframe'); attempt++) {
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      }
      const owner = container.querySelector<HTMLIFrameElement>('iframe');
      if (!owner?.contentWindow) throw new Error('Owner frame missing');
      Object.defineProperties(owner, {
        clientWidth: { configurable: true, value: 300 }, clientHeight: { configurable: true, value: 140 },
      });
      spyOn(owner, 'getBoundingClientRect').mockReturnValue(new dom.DOMRect(20, 30, 300, 140));
      await act(async () => {
        owner.focus();
        window.dispatchEvent(new MessageEvent('message', { source: owner.contentWindow, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
        window.dispatchEvent(new MessageEvent('message', { source: owner.contentWindow, data: {
          channel: 'openchamber.sdk', v: 1, type: 'popover-open', id: 'open-revocable',
          payload: { id: 'revocable', anchor: { x: 1, y: 1, width: 20, height: 20 }, width: 240, height: 120, data: null },
        } }));
      });
      const child = document.querySelector<HTMLIFrameElement>('[data-guest-popover-overlay] iframe');
      if (!child?.contentWindow) throw new Error('Revocable child missing');
      const revocableSource = child.contentWindow;
      useInputStore.getState().setPendingInputText(null);
      await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { source: revocableSource, data: { channel: 'openchamber.sdk', v: 1, type: 'hello' } }));
        window.dispatchEvent(new MessageEvent('message', { source: revocableSource, data: {
          channel: 'openchamber.sdk', v: 1, type: 'compose', id: 'authorized-compose', payload: { text: 'authorized child mutation' },
        } }));
        await Promise.resolve();
      });
      expect(useInputStore.getState().pendingInputText).toBe('authorized child mutation');
      useInputStore.getState().setPendingInputText(null);
      await act(async () => {
        useGuestsStore.getState().replaceCatalog([revoked], runtimeKey);
        window.dispatchEvent(new MessageEvent('message', { source: revocableSource, data: {
          channel: 'openchamber.sdk', v: 1, type: 'compose', id: 'revoked-compose', payload: { text: 'revoked child mutation' },
        } }));
      });
      expect(useInputStore.getState().pendingInputText).toBeNull();
      expect(document.querySelector('[data-guest-popover-overlay]')).toBeNull();
    }
  } finally {
    await act(async () => {
      resolveChildService?.(Response.json({ status: 200, body: 'commit detail' }));
      root.unmount();
    });
    for (const post of iframePosts) post.mockRestore();
    fetch.mockRestore();
    useProjectsStore.setState(previousProjects, true);
    if (contentWindowDescriptor) Object.defineProperty(dom.HTMLIFrameElement.prototype, 'contentWindow', contentWindowDescriptor);
    else Reflect.deleteProperty(dom.HTMLIFrameElement.prototype, 'contentWindow');
    if (indexedDBDescriptor) Object.defineProperty(globalThis, 'indexedDB', indexedDBDescriptor);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
    setRuntimeUrlResolver(previousRuntimeUrlResolver);
    opencodeClient.reconnectToRuntimeBaseUrl();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    await dom.happyDOM.close();
    for (const frameWindow of iframeWindows.values()) await frameWindow.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a folded source shows the last summary only for the work it read', async () => {
  const dom = new Window({ url: 'http://status.test' });
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Event: dom.Event, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const resolver = getRuntimeUrlResolver();
  configureRuntimeUrlResolver({ apiBaseUrl: 'http://status.test' });
  const previousLocale = useI18nStore.getState();
  const previousExpanded = useUIStore.getState().workStatusExpandedSections;
  useUIStore.setState({ workStatusExpandedSections: {} });
  const guest: InstalledGuest = {
    id: 'clock', name: 'Clock', icon: 'time', statusSource: { path: '/clock', interval: 60_000 },
    statusDefaultExpanded: false, statusRequiresProject: true,
    capabilities: { requested: ['service'], granted: ['service'] },
  };
  const answer = (summary?: string) => {
    const view: GuestStatusView = {
      rows: [{ kind: 'line', id: 'reading', label: 'Time' }],
      controls: [{ kind: 'button', id: 'refresh', label: 'Refresh' }],
      summary,
    };
    return Response.json({ status: 200, body: JSON.stringify(view) });
  };
  let reply = () => Promise.resolve(answer('UTC 10:15'));
  let finishAction: (response: Response) => void = () => undefined;
  const pendingAction = new Promise<Response>((resolve) => { finishAction = resolve; });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation((_input, init) => (
    JSON.parse(String(init?.body)).method === 'POST' ? pendingAction : reply()
  ));
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (directory: string | null, sessionId: string) => act(async () => root.render(
    <I18nProvider><WorkStatusExtensionSection guest={guest} directory={directory} sessionId={sessionId} /></I18nProvider>,
  ));
  const header = () => container.querySelector<HTMLButtonElement>('button[aria-expanded]');
  const refresh = () => container.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]');
  const toggle = () => act(async () => {
    const button = header();
    if (!button) throw new Error('Clock header missing');
    button.click();
  });
  const summaryText = () => {
    const id = header()?.getAttribute('aria-describedby');
    return id ? container.querySelector(`[id="${id}"]`)?.textContent ?? null : null;
  };
  try {
    await render('/alpha', 'ses_alpha');
    expect(fetch.mock.calls).toHaveLength(0);
    expect(summaryText()).toBeNull();
    await toggle();
    expect(container.textContent).toContain('Time');
    expect(summaryText()).toBeNull();

    await act(async () => refresh()?.click());
    expect(refresh()?.disabled).toBe(true);
    await act(async () => { await useI18nStore.getState().applyProfileLocale('ar'); });
    expect(dom.document.documentElement.dir).toBe('rtl');
    expect(refresh()?.disabled).toBe(true);
    await act(async () => finishAction(Response.json({ status: 204, body: '' })));
    expect(refresh()?.disabled).toBe(false);

    await toggle();
    expect(container.querySelector('[data-guest-status-body]')).toBeNull();
    expect(summaryText()).toBe('UTC 10:15');

    const initialReads = fetch.mock.calls.length;
    let release: (response: Response) => void = () => undefined;
    reply = () => new Promise((resolve) => { release = resolve; });
    await toggle();
    expect(fetch.mock.calls).toHaveLength(initialReads + 1);
    await toggle();
    await act(async () => release(answer('Late reading')));
    expect(summaryText()).toBe('UTC 10:15');

    reply = () => Promise.resolve(answer());
    await toggle();
    await toggle();
    expect(summaryText()).toBeNull();

    reply = () => Promise.resolve(answer('UTC 10:47'));
    await act(async () => {
      flushSync(() => header()?.click());
      // Let the request settle, then fold before React commits the queued rows.
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(container.textContent).not.toContain('Time');
      flushSync(() => header()?.click());
    });
    expect(summaryText()).toBe('UTC 10:47');
    await render('/beta', 'ses_alpha');
    expect(summaryText()).toBeNull();
    reply = () => Promise.resolve(answer('JST 19:15'));
    await toggle();
    await toggle();
    expect(summaryText()).toBe('JST 19:15');
    const reads = fetch.mock.calls.length;
    await render('/beta', 'ses_other');
    expect(summaryText()).toBeNull();
    await render('/alpha', 'ses_alpha');
    expect(summaryText()).toBeNull();
    await render(null, 'ses_alpha');
    expect(header()).toBeNull();
    expect(fetch.mock.calls).toHaveLength(reads);
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    setRuntimeUrlResolver(resolver);
    useI18nStore.setState(previousLocale, true);
    useUIStore.setState({ workStatusExpandedSections: previousExpanded });
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a project-required status section reports absent without the actual Work Status directory', async () => {
  const dom = new Window({ url: 'http://guest.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, getComputedStyle: dom.getComputedStyle.bind(dom), Event: dom.Event,
    IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
    reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
    themeMode: 'light', setThemeMode: () => {},
    lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
  };
  const guest: InstalledGuest = {
    id: 'project-status', name: 'Project status', icon: 'git-commit', statusEntry: 'status/index.html', statusRequiresProject: true,
    capabilities: { requested: [], granted: [] },
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const presence: Array<[string, boolean]> = [];
  try {
    for (const directory of [null, '']) {
      await act(async () => root.render(<I18nProvider><ThemeSystemContext.Provider value={themeContext}>
        <PresenceContext.Provider value={(id, present) => presence.push([id, present])}>
          <WorkStatusExtensionSection guest={guest} directory={directory} sessionId={null} />
        </PresenceContext.Provider>
      </ThemeSystemContext.Provider></I18nProvider>));
      expect(container.querySelector('[data-guest-status-body]')).toBeNull();
    }
    expect(presence.some(([, present]) => !present)).toBe(true);
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a machine source section reads and acts through its machine with that machine\'s directory', async () => {
  const dom = new Window({ url: 'http://status.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Event: dom.Event, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const resolver = getRuntimeUrlResolver();
  configureRuntimeUrlResolver({ apiBaseUrl: 'http://status.test' });
  const previousExpanded = useUIStore.getState().workStatusExpandedSections;
  useUIStore.setState({ workStatusExpandedSections: {} });
  const view: GuestStatusView = {
    rows: [{ kind: 'line', id: 'zone', label: 'Zone', value: 'UTC' }],
    controls: [{ kind: 'button', id: 'refresh', label: 'Refresh' }],
  };
  const serviceCallSchema = z.object({
    call: z.string(),
    payload: z.object({
      method: z.string(),
      path: z.string(),
      query: z.record(z.string(), z.string()).optional(),
      body: z.string().optional(),
    }),
  });
  const requests: Array<{ url: string; body: z.infer<typeof serviceCallSchema> }> = [];
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes(`/api/openchamber/nodes/${NODE}/guests/clock/call`)) return Response.json({});
    const body = serviceCallSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    requests.push({ url, body });
    if (body.payload.method === 'POST') return Response.json({ status: 204, body: '' });
    return Response.json({ status: 200, body: JSON.stringify(view) });
  });
  const guest: MachineGuest = {
    id: `node:${NODE}:clock`, name: 'Clock', icon: 'time', statusTitle: 'Clock · Shop',
    statusSource: { path: '/clock', interval: 60_000 },
    capabilities: { requested: ['service'], granted: ['service'] },
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const settle = async () => {
    for (let round = 0; round < 30; round += 1) await act(async () => { await Promise.resolve(); });
  };
  try {
    await act(async () => root.render(
      <I18nProvider><WorkStatusExtensionSection guest={guest} directory={`/nodes/${NODE}/repo`} sessionId="ses_machine" /></I18nProvider>,
    ));
    for (let round = 0; round < 100 && !container.textContent?.includes('Zone'); round += 1) await settle();
    expect(container.textContent).toContain('Clock · Shop');
    expect(container.querySelector(`[data-guest-status-body="node:${NODE}:clock"]`)).not.toBeNull();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toContain(`/api/openchamber/nodes/${NODE}/guests/clock/call`);
    expect(requests[0]?.body).toEqual({
      call: 'service',
      payload: { method: 'GET', path: '/clock', query: { locale: 'en', directory: '/repo', sessionId: 'ses_machine' } },
    });

    const refresh = container.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]');
    if (!refresh) throw new Error('Refresh control missing');
    await act(async () => refresh.click());
    await settle();
    expect(requests).toHaveLength(3);
    expect(requests[1]?.body).toMatchObject({
      call: 'service',
      payload: { method: 'POST', path: '/clock', query: { locale: 'en', directory: '/repo', sessionId: 'ses_machine' }, body: JSON.stringify({ id: 'refresh' }) },
    });
    expect(requests[2]?.body).toMatchObject({
      call: 'service',
      payload: { method: 'GET', path: '/clock', query: { locale: 'en', directory: '/repo', sessionId: 'ses_machine' } },
    });
  } finally {
    await act(async () => root.unmount());
    fetch.mockRestore();
    setRuntimeUrlResolver(resolver);
    useUIStore.setState({ workStatusExpandedSections: previousExpanded });
    await dom.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test('a folded iframe status section keeps its last summary for the same scope and clears on null or scope change', async () => {
  await import('@/components/layout/PluginPane');
  const dom = new Window({ url: 'http://guest-summary.test', settings: { disableIframePageLoading: true } });
  const iframeWindows = new Map<HTMLIFrameElement, Window>();
  const iframeMessages = new Map<HTMLIFrameElement, HostMessage[]>();
  const iframePosts: Array<ReturnType<typeof spyOn>> = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator,
    localStorage: dom.localStorage, getComputedStyle: dom.getComputedStyle.bind(dom),
    Event: dom.Event, MessageEvent: dom.MessageEvent,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, DocumentFragment: dom.DocumentFragment,
    MutationObserver: dom.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target.includes('/frame-grant')) return Response.json({ grant: 'grant-summary', expiresAt: Date.now() + 60_000 });
    if (target.includes('/auth/url-token')) return Response.json({ token: 'scoped-summary', expiresAt: Date.now() + 60_000 });
    if (target.includes('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    if (target.includes('/session/active')) return Response.json({ data: {} });
    if (new URL(target).pathname.endsWith('/shell')) return Response.json({ location: { directory: null }, data: [] });
    if (target.includes('/location')) return Response.json({ directory: '/alpha', project: { id: 'alpha', directory: '/alpha', canonical: '/alpha' } });
    if (target.includes('/fs/home')) return Response.json({ home: '/home/test' });
    if (target.includes('/config')) return Response.json([]);
    if (target.includes('/project')) return Response.json([]);
    if (target.includes('/vcs')) return Response.json({ data: { branch: { current: 'main', default: 'main' } } });
    return Response.json({ data: [], cursor: {} });
  });
  const sdk = OpenCode.make({ baseUrl: 'http://sync-summary.test', fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith('/shell')) return Response.json({ location: { directory: null }, data: [] });
    if (path.endsWith('/event')) return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    return Response.json(path.endsWith('/session/active') ? {} : { data: [] });
  } });
  const theme = getDefaultTheme(false);
  const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], setTheme: () => {}, customThemesLoading: false,
    reloadCustomThemes: async () => {}, importTheme: async () => theme, deleteImportedTheme: async () => {},
    themeMode: 'light', setThemeMode: () => {},
    lightThemeId: theme.metadata.id, darkThemeId: theme.metadata.id, setLightThemePreference: () => {}, setDarkThemePreference: () => {},
  };
  const guest: InstalledGuest = {
    id: 'iframe-clock', name: 'Clock', icon: 'time', statusEntry: 'status/index.html', statusTitle: 'Clock', statusHeight: 96,
    storageId: '33333333-3333-4333-8333-333333333333', version: '1.0.0', revision: 1,
    capabilities: { requested: [], granted: [] },
  };
  const previousRuntimeUrlResolver = getRuntimeUrlResolver();
  configureRuntimeUrlResolver({ apiBaseUrl: 'http://sync-summary.test' });
  opencodeClient.reconnectToRuntimeBaseUrl();
  const runtimeKey = getRuntimeKey();
  const previousExpanded = useUIStore.getState().workStatusExpandedSections;
  const previousSessionId = useSessionUIStore.getState().currentSessionId;
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([guest], runtimeKey);
  useUIStore.setState({ workStatusExpandedSections: {} });
  useSessionUIStore.setState({ currentSessionId: 'ses_1' });
  const contentWindowDescriptor = Object.getOwnPropertyDescriptor(dom.HTMLIFrameElement.prototype, 'contentWindow');
  Object.defineProperty(dom.HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get(this: HTMLIFrameElement) {
      let frameWindow = iframeWindows.get(this);
      if (!frameWindow) {
        frameWindow = new Window();
        iframeWindows.set(this, frameWindow);
        const frameMessages: HostMessage[] = [];
        iframeMessages.set(this, frameMessages);
        iframePosts.push(spyOn(frameWindow, 'postMessage').mockImplementation((data) => {
          frameMessages.push(hostMessageSchema.parse(data));
        }));
      }
      return frameWindow;
    },
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const renderSection = (directory: string, sessionId: string | null, activeGuest: InstalledGuest = guest) => act(async () => root.render(
    <I18nProvider><ThemeSystemContext.Provider value={themeContext}>
      <SyncProvider sdk={sdk} directory={directory}>
        <WorkStatusExtensionSection guest={activeGuest} directory={directory} sessionId={sessionId} />
      </SyncProvider>
    </ThemeSystemContext.Provider></I18nProvider>,
  ));
  const waitForFrame = async () => {
    for (let attempt = 0; attempt < 50 && !container.querySelector('iframe'); attempt += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    const frame = container.querySelector<HTMLIFrameElement>('iframe');
    if (!frame?.contentWindow) throw new Error('Status iframe did not mount');
    return frame;
  };
  const header = () => container.querySelector<HTMLButtonElement>('button[aria-expanded]');
  const toggle = () => act(async () => {
    const button = header();
    if (!button) throw new Error('Header missing');
    button.click();
  });
  const summaryText = () => {
    const id = header()?.getAttribute('aria-describedby');
    return id ? container.querySelector(`[id="${id}"]`)?.textContent ?? null : null;
  };
  const sendFrom = (frame: HTMLIFrameElement, message: GuestMessage) => act(async () => {
    window.dispatchEvent(new MessageEvent('message', { source: frame.contentWindow, data: message }));
    await Promise.resolve();
  });
  // The scope the frame last heard, which is what its SDK sends back with a summary.
  const scopeOf = (frame: HTMLIFrameElement) => (iframeMessages.get(frame) ?? []).flatMap((message) => (
    message.type === 'ready' && message.payload.statusScope !== undefined ? [message.payload.statusScope] : []
  )).at(-1) ?? 1;
  const publish = (frame: HTMLIFrameElement, id: string, summary: string | null, scope = scopeOf(frame)) => (
    sendFrom(frame, { channel: 'openchamber.sdk', v: 1, type: 'status-summary', id, payload: { summary, scope } })
  );
  try {
    await renderSection('/alpha', 'ses_1');
    const firstFrame = await waitForFrame();
    await sendFrom(firstFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    const firstMessages = iframeMessages.get(firstFrame) ?? [];
    expect(firstMessages.find((message) => message.type === 'ready')).toMatchObject({
      payload: { surface: 'status', features: { statusSummary: true } },
    });

    await publish(firstFrame, 'sum-1', '  UTC 10:15  ');
    expect(firstMessages.find((message) => message.type === 'result' && message.id === 'sum-1')).toMatchObject({ ok: true });
    expect(summaryText()).toBeNull();

    await toggle();
    expect(container.querySelector('iframe')).toBeNull();
    expect(summaryText()).toBe('UTC 10:15');

    await publish(firstFrame, 'sum-late', 'Late after fold');
    expect(summaryText()).toBe('UTC 10:15');

    await toggle();
    expect(summaryText()).toBeNull();
    const secondFrame = await waitForFrame();
    await sendFrom(secondFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    await publish(secondFrame, 'sum-2', 'UTC 10:47');
    await toggle();
    expect(container.querySelector('iframe')).toBeNull();
    expect(summaryText()).toBe('UTC 10:47');

    await toggle();
    const thirdFrame = await waitForFrame();
    await sendFrom(thirdFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    await publish(thirdFrame, 'sum-clear', null);
    await toggle();
    expect(summaryText()).toBeNull();

    await toggle();
    const fourthFrame = await waitForFrame();
    await sendFrom(fourthFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    const fourthMessages = iframeMessages.get(fourthFrame) ?? [];
    const pushedSessionIds = () => fourthMessages.flatMap((message) => (
      message.type === 'session' ? [message.payload.session?.id ?? null] : []
    ));
    expect(pushedSessionIds().at(-1)).toBe('ses_1');
    await publish(fourthFrame, 'sum-3', 'UTC 11:05');
    await act(async () => { useSessionUIStore.setState({ currentSessionId: 'ses_2' }); await Promise.resolve(); });
    expect(pushedSessionIds().at(-1)).toBe('ses_1');
    await renderSection('/alpha', 'ses_2');
    expect(container.querySelector('iframe')).toBe(fourthFrame);
    expect(pushedSessionIds().at(-1)).toBe('ses_2');
    await publish(fourthFrame, 'sum-4', 'UTC 11:05');
    await toggle();
    expect(summaryText()).toBe('UTC 11:05');

    await renderSection('/alpha', 'ses_1');
    expect(summaryText()).toBeNull();
    await renderSection('/alpha', 'ses_2');
    expect(summaryText()).toBeNull();

    // A summary the frame sent before a switch arrives after it, with the same frame still open.
    for (const [directory, sessionId] of [['/alpha', 'ses_1'], ['/beta', 'ses_1']] as const) {
      await toggle();
      const openFrame = await waitForFrame();
      await sendFrom(openFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
      const oldScope = scopeOf(openFrame);
      await renderSection(directory, sessionId);
      expect(container.querySelector('iframe')).toBe(openFrame);
      const staleId = `stale-${directory}`;
      await publish(openFrame, staleId, 'Previous work', oldScope);
      expect((iframeMessages.get(openFrame) ?? []).find((message) => message.type === 'result' && message.id === staleId))
        .toMatchObject({ ok: false, code: 'HOST_REJECTED' });
      await toggle();
      expect(summaryText()).toBeNull();

      await toggle();
      const reopened = await waitForFrame();
      await sendFrom(reopened, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
      await publish(reopened, `current-${directory}`, `Now in ${directory}`);
      await toggle();
      expect(summaryText()).toBe(`Now in ${directory}`);
    }
    await renderSection('/alpha', 'ses_2');

    await toggle();
    const fifthFrame = await waitForFrame();
    await sendFrom(fifthFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    await publish(fifthFrame, 'sum-5', 'UTC 11:20');
    await toggle();
    expect(summaryText()).toBe('UTC 11:20');

    await renderSection('/beta', 'ses_2');
    expect(summaryText()).toBeNull();

    await toggle();
    const sixthFrame = await waitForFrame();
    await sendFrom(sixthFrame, { channel: 'openchamber.sdk', v: 1, type: 'hello' });
    await publish(sixthFrame, 'sum-6', 'JST 20:20');
    await toggle();
    expect(summaryText()).toBe('JST 20:20');

    const upgraded = { ...guest, revision: 2 };
    await act(async () => { useGuestsStore.getState().replaceCatalog([upgraded], runtimeKey); });
    await renderSection('/beta', 'ses_2', upgraded);
    expect(summaryText()).toBeNull();
  } finally {
    await act(async () => { root.unmount(); });
    for (const post of iframePosts) post.mockRestore();
    fetch.mockRestore();
    if (contentWindowDescriptor) Object.defineProperty(dom.HTMLIFrameElement.prototype, 'contentWindow', contentWindowDescriptor);
    else Reflect.deleteProperty(dom.HTMLIFrameElement.prototype, 'contentWindow');
    setRuntimeUrlResolver(previousRuntimeUrlResolver);
    opencodeClient.reconnectToRuntimeBaseUrl();
    useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
    useUIStore.setState({ workStatusExpandedSections: previousExpanded });
    useSessionUIStore.setState({ currentSessionId: previousSessionId });
    await dom.happyDOM.close();
    for (const frameWindow of iframeWindows.values()) await frameWindow.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
