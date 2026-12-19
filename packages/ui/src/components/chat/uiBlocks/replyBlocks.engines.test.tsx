import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { OpenCode } from '@opencode/client';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { SyncSystem } from '@/sync/sync-runtime-context';
import { IslandHub } from '../engine/native/islandHub';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  HTMLAnchorElement: browser.HTMLAnchorElement, Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  Event: browser.Event, MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent,
  Range: browser.Range, XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver,
  CSSStyleSheet: browser.CSSStyleSheet, getComputedStyle: browser.getComputedStyle.bind(browser),
  ResizeObserver: browser.ResizeObserver, requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
Object.defineProperty(globalThis, 'customElements', { configurable: true, value: browser.customElements });
const theme = getDefaultTheme(false);
const directory = '/project';
const sessionId = 'ses_example';

let Native: typeof import('../engine/native/markdown/nativeMarkdown');
let Renderer: typeof import('../MarkdownRendererImpl');
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let SyncRuntimeContext: typeof import('@/sync/sync-runtime-context')['SyncRuntimeContext'];
let SyncContext: typeof import('@/sync/sync-runtime-context')['SyncContext'];
let sync: SyncSystem;
const reactHost = document.createElement('div');
const nativeHost = document.createElement('div');
const islandRoot = document.createElement('div');
let react: Root;
let portals: Root;
let restoreFetch: (() => void) | undefined;
beforeAll(async () => {
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
    const url = new URL(request instanceof Request ? request.url : String(request), browser.location.origin);
    if (url.pathname === '/api/fs/find-by-name') return Response.json({ paths: [] });
    if (url.pathname === '/api/location') return Response.json({ directory, project: { directory } });
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/home/test' });
    if (url.pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
    if (url.pathname.includes('/event')) return new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } });
    if (url.pathname === '/api/config' || url.pathname === '/api/config/settings') return Response.json({ data: [] });
    if (url.pathname === '/api/session') return Response.json({ data: [], cursor: {} });
    if (url.pathname === `/api/session/${sessionId}`) return Response.json({
      data: {
        id: sessionId, location: { directory }, projectID: 'project', title: 'Example',
        time: { created: 1, updated: 1 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      },
    });
    return Response.json({}, { status: 404 });
  });
  restoreFetch = () => fetch.mockRestore();
  const sdk = OpenCode.make({ baseUrl: browser.location.origin, fetch: globalThis.fetch });
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  useDirectoryStore.setState({ currentDirectory: directory });
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  useProjectsStore.setState({ projects: [{ id: 'project', path: directory }] });
  ({ SyncContext, SyncRuntimeContext } = await import('@/sync/sync-runtime-context'));
  const { ChildStoreManager } = await import('@/sync/child-store');
  const { SessionMessageLoader } = await import('@/sync/session-message-loader');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { opencodeClient } = await import('@/lib/opencode/client');
  const childStores = new ChildStoreManager();
  const runtimeKey = getRuntimeKey();
  sync = {
    sdk, directory, childStores, runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    currentDirectory: { get: () => directory, subscribe: () => () => undefined },
  };
  Native = await import('../engine/native/markdown/nativeMarkdown');
  Renderer = await import('../MarkdownRendererImpl');
  await import('./ReplyUiBlock');
  I18nProvider = (await import('@/lib/i18n')).I18nProvider;
  document.body.append(reactHost, nativeHost, islandRoot);
  react = createRoot(reactHost);
  portals = createRoot(islandRoot);
});
afterAll(async () => {
  await act(() => { react?.unmount(); portals?.unmount(); });
  sync?.messageLoader.dispose();
  restoreFetch?.();
  browser.happyDOM.abort();
});

function Providers({ children }: { children: React.ReactNode }) {
  return <SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}>
    <I18nProvider>{children}</I18nProvider>
  </SyncContext.Provider></SyncRuntimeContext.Provider>;
}

const ask = 'root = Stack([policy, date])\npolicy = Card("Q1: Which document?", [Button("Use version 1.1", "primary"), Button("Keep the old rules")])\ndate = Card("Q2: When?", [Button("On the return date"), Button("On the following day")])';
const fenceOf = (language: string, body: string) => `\`\`\`${language}\n${body}\n\`\`\``;
const cases = {
  labelled: `Pick:\n\n${fenceOf('openui-lang', ask)}\n\nThanks.`,
  openui: fenceOf('openui', ask),
  tag: `<openui-lang>\n${ask}\n</openui-lang>`,
  bare: fenceOf('', ask),
  bareTrailingNewline: `\`\`\`\n${ask}\n\n\`\`\``,
  bodyLabel: `\`\`\`\nopenui-lang\n${ask}\n\`\`\`\n`,
  crlf: fenceOf('openui-lang', ask).replaceAll('\n', '\r\n'),
  quote: `> ${fenceOf('openui', ask).replaceAll('\n', '\n> ')}`,
  list: `- item\n\n  ${fenceOf('openui-lang', ask).replaceAll('\n', '\n  ')}`,
  disclosure: `<details open><summary>Release options</summary>\n${fenceOf('openui-lang', ask)}\n</details>`,
  disclosureBlankLine: `<details><summary>Release options</summary>\n\n${fenceOf('openui', ask)}\n\n</details>\n\nAfter.`,
  indentedBody: fenceOf('openui-lang', ask.split('\n').map((line) => `  ${line}`).join('\n')),
} satisfies Record<string, string>;

const draftKey = 'oc.ui-block.reply-draft.v1:';
const rendered = async (draw: () => Promise<void>): Promise<string[]> => {
  const asked: string[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (key: string) => { asked.push(key); return null; }, setItem: () => undefined, removeItem: () => undefined },
  });
  try {
    await act(draw);
    await act(async () => {
      for (let tick = 0; tick < 200; tick += 1) await Promise.resolve();
    });
    return asked.flatMap((key) => (key.startsWith(draftKey) ? [String(JSON.parse(key.slice(draftKey.length))[4])] : []));
  } finally {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
  }
};

const settledPart = (messageId: string, text: string) => ({
  id: `${messageId}:text:0`, sessionID: sessionId, messageID: messageId, type: 'text' as const, text, time: { start: 1, end: 2 },
});

const byReact = (messageId: string, text: string) => rendered(async () => {
  react.render(<Providers><Renderer.MarkdownRenderer content={text} messageId={messageId} part={settledPart(messageId, text)} isAnimated={false} /></Providers>);
});

const byNative = async (messageId: string, text: string) => {
  const hub = new IslandHub();
  const view = new Native.NativeMarkdownView({ messageId, directory, theme, uiBlocks: true, sessionId }, hub);
  nativeHost.replaceChildren(view.element);
  try {
    return await rendered(async () => {
      view.update(text, false);
      hub.commit();
      portals.render(<Providers>{hub.getSnapshot().map((island) => createPortal(island.element, island.node, island.id))}</Providers>);
    });
  } finally {
    await act(async () => { portals.render(null); });
    view.dispose();
  }
};

for (const [name, text] of Object.entries(cases)) {
  test(`${name}: the keys the list reads are the keys both Markdown engines draw`, async () => {
    const { loadProgramCheck } = await import('./taggedBlocks');
    const { replyBlocksIn } = await import('./replyBlocks');
    await loadProgramCheck();
    const expected = replyBlocksIn(text).map((block) => block.key);
    expect(expected).toHaveLength(1);
    expect(await byReact(`msg_${name}_react`, text)).toEqual(expected);
    expect(await byNative(`msg_${name}_native`, text)).toEqual(expected);
  });
}
