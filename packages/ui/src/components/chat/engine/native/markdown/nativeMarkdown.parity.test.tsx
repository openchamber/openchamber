import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { OpenCode } from '@opencode/client';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { GuestLinkRule } from '@/lib/guests/links';
import type { GuestInlineWidgetRule } from '@/lib/guests/inline-widgets';
import type { SyncSystem } from '@/sync/sync-runtime-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { IslandHub } from '../islandHub';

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
const filePath = '/project/src/file.ts';
const introPath = '/project/docs/scripts/intro.md';
const sessionId = 'ses_example';

let Native: typeof import('./nativeMarkdown');
let Renderer: typeof import('../../../MarkdownRendererImpl');
let ParityHarness: typeof import('../testing/parity')['ParityHarness'];
let NativeMarkdownIslands: typeof import('./markdownIslands')['NativeMarkdownIslands'];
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
    if (url.pathname === '/api/fs/stat') return Response.json({ exists: url.searchParams.get('path') === filePath });
    if (url.pathname === '/api/fs/find-by-name') return Response.json({ paths: url.searchParams.get('name') === 'scripts/intro.md' ? [introPath] : [] });
    if (url.pathname === '/api/guests/ci/inline-widgets/content') {
      return Response.json({ widget: { tone: 'success', parts: [{ icon: 'checkbox-circle-line' }, { text: 'Build #1234' }, { badge: 'passed', tone: 'success' }] } });
    }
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
  Native = await import('./nativeMarkdown');
  Renderer = await import('../../../MarkdownRendererImpl');
  ({ ParityHarness } = await import('../testing/parity'));
  NativeMarkdownIslands = (await import('./markdownIslands')).NativeMarkdownIslands;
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

type NormalizedNode = string | null | {
  tag: string;
  attributes: (string | null | undefined)[][];
  children: NormalizedNode[];
};

function normalized(element: Element): NormalizedNode {
  const clone = element.cloneNode(true);
  if (!(clone instanceof Element)) throw new Error('Expected a Markdown root element');
  for (const host of clone.querySelectorAll('[data-oc-island]')) host.replaceWith(...Array.from(host.childNodes));
  for (const button of clone.querySelectorAll('[data-streamdown="code-block-actions"] > button[data-row-tooltip]')) {
    button.removeAttribute('data-row-tooltip');
  }
  const serialize = (node: Node): NormalizedNode => {
    if (!(node instanceof Element)) return node.textContent;
    const attrs = node.getAttributeNames().sort().map((name) => {
      const value = node.getAttribute(name)?.replace(/base-ui-_r_[a-z0-9]+_/g, 'base-ui-generated') ?? null;
      return [name, name === 'style' ? value?.replace(/\s*:\s*/g, ':').replace(/\s*;\s*/g, ';').replace(/;$/, '') : value];
    });
    return { tag: node.localName, attributes: attrs, children: Array.from(node.childNodes, serialize) };
  };
  clone.normalize();
  return serialize(clone);
}

const corpus = {
  prose: '# Heading\n\n## Smaller\n\nA *word* with **strength**, ~~struck~~ and `code`. An actual\nline break  \nis here.\n\n---\n\n> Quoted *text*.\n\n> [!WARNING]\n> Be careful.\n\n<details><summary>More</summary>\n\nInside **details**.\n\n</details>',
  lists: '- one\n  - nested\n  - more\n- two\n\n3. third\n4. fourth\n\n## Loose\n\n- first paragraph\n\n  second paragraph\n\n- another item\n\n## Task list\n\n- [ ] Open\n- [x] Done',
  links: `[named](https://example.com/path) https://example.org [mail](mailto:user@example.com) [relative](./page) [file](${filePath}) \`src/file.ts\` [session](openchamber://session/${sessionId}) [bad](javascript:alert(1))`,
  footnotes: 'Here is a footnote[^note].\n\n[^note]: The referenced note.',
  fences: '```javascript\nconst x = 1;\n```\n\n```bash\nprintf "works"\n```\n\n```unknown\none\n\nthree\n```\n\n```text\nthis one never closed',
  proposal: '```diff\n-old\n+new\n```',
  widgets: '| Name | Count |\n| --- | ---: |\n| [`id`](https://example.com) | 1 |\n\n![remote](https://example.com/snapshot.png)',
  math: 'Inline \\(x^2 + 1\\) is here.\n\n\\[\n\\sqrt{\\frac{a}{b}}=2,\\quad\\overrightarrow{AB}\n\\]',
  script: '漢字**强调**と~~日本語~~。\n\nهذا نص عربي مع TypeScript\n\nשלום **עולם**',
  raw: 'Raw <b>text</b> and [<i>link</i>](./page).\n\n<div>Another bit.</div>\n\n\u200B\n\n\u2060',
  long: `A long message ${'with a repeated phrase '.repeat(1800)}ends here.\n\n\u200B`,
  invisible: '\u200B\n\n\u2060',
  bareLinks: 'Read en.wikipedia.org/wiki/Україна?lang=uk#Історія, models.dev and [named](https://example.com/path).',
};

async function fixture(messageId: string, source: string, streaming: boolean) {
  const hub = new IslandHub();
  const enableFileReferences = messageId.startsWith('links');
  const user = messageId.startsWith('user');
  const guestLinks: GuestLinkRule[] | undefined = messageId.startsWith('guest') ? [{
    guestId: 'tasks', action: 'attach', keys: ['DEMO'],
    urls: {
      origin: 'https://tasks.example.com',
      identifierPattern: '^DEMO-\\d+$',
      patterns: [{ path: '^/tasks/(DEMO-\\d+)$' }],
      itemTemplate: '/tasks/{id}',
    },
  }] : undefined;
  const inlineWidgets: GuestInlineWidgetRule[] | undefined = messageId.startsWith('widget-') ? [{
    runtimeKey: sync.runtimeKey, installation: {}, guestId: 'prs', name: 'PrStatus', args: ['url', 'id'], content: false,
    urls: { origin: 'https://github.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/[^/]{1,256}/[^/]{1,256}/pull/(\\d{1,16})(?:/|$)' }] },
    template: { parts: [{ icon: 'github' }, { text: '#{id}' }], action: { block: { name: 'PrCard', args: { url: '{url}' } } } },
  }, {
    runtimeKey: sync.runtimeKey, installation: {}, guestId: 'ci', name: 'CiRun', args: ['id'], content: true,
    urls: { origin: 'https://ci.example.test', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/runs/(\\d{1,16})$' }] },
    template: { parts: [{ icon: 'play' }, { text: 'Build #{id}', mono: true }] },
  }] : undefined;
  const { useGuestsStore } = await import('@/lib/guests/store');
  const originalGuests = useGuestsStore.getState().guests;
  if (guestLinks) useGuestsStore.setState({
    guests: [{ id: 'tasks', name: 'Tasks', icon: 'task', capabilities: { requested: ['links'], granted: ['links'] } }],
  });
  if (inlineWidgets) useGuestsStore.setState({
    guests: [{ id: 'prs', name: 'PRs', icon: 'github', capabilities: { requested: ['inlineWidgets'], granted: ['inlineWidgets'] },
      blocks: [{ name: 'PrCard', description: 'A pull request', args: ['url'], entry: 'blocks/pr.html', height: 200 }] }],
  });
  const view = new Native.NativeMarkdownView({ messageId, directory, theme, enableFileReferences, user, guestLinks, inlineWidgets }, hub);
  nativeHost.replaceChildren(view.element);
  const draw = async (content: string, live: boolean) => {
    await act(async () => {
      view.update(content, live);
      hub.commit();
      react.render(<Providers>{user ? (
        <Renderer.SimpleMarkdownRenderer content={content} literalText singleTilde={false} disableLinkSafety enableFileReferences={false} />
      ) : (
        <Renderer.MarkdownRenderer content={content} messageId={messageId} isAnimated={false}
          isStreaming={live} enableFileReferences={enableFileReferences} guestLinks={guestLinks} inlineWidgets={inlineWidgets} />
      )}</Providers>);
      portals.render(<Providers>
        {hub.getSnapshot().map((island) => createPortal(island.element, island.node, island.id))}
      </Providers>);
    });
  };
  const compare = () => {
    const oracle = reactHost.querySelector('[data-markdown-content]');
    if (!oracle) throw new Error('React Markdown did not mount');
    expect(normalized(view.element)).toEqual(normalized(oracle));
  };
  try {
    if (streaming) {
      const stride = Math.max(9, Math.ceil(source.length / 6));
      for (let end = stride; end < source.length; end += stride) await draw(source.slice(0, end), true);
      await draw(source, true);
      compare();
      if (messageId.startsWith('fences')) expect(hub.getSnapshot()).toHaveLength(0);
    }
    await draw(source, false);
    compare();
    if (messageId.startsWith('fences')) expect(hub.getSnapshot()).toHaveLength(0);
    if (messageId.startsWith('proposal')) {
      expect(view.element.querySelector('[data-streamdown="code-block-actions"]')?.children.length).toBe(1);
    }
    if (enableFileReferences) {
      const refs = Array.from(view.element.querySelectorAll<HTMLElement>('[data-openchamber-file-path]'));
      expect(refs.map((ref) => ref.getAttribute('data-openchamber-file-path'))).toEqual([filePath, filePath]);
      expect(refs[1]?.getAttribute('tabindex')).toBe('0');
      const { useUIStore } = await import('@/stores/useUIStore');
      const { useSessionUIStore } = await import('@/sync/session-ui-store');
      const open = spyOn(browser, 'open').mockImplementation(() => null);
      const { useProjectsStore } = await import('@/stores/useProjectsStore');
      useProjectsStore.setState({ projects: [{ id: 'project', path: directory }] });
      try {
        const sessionClick = new MouseEvent('click', { bubbles: true, cancelable: true });
        await act(async () => {
          refs[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
          view.element.querySelector<HTMLElement>('a[href="https://example.com/path"]')?.click();
          view.element.querySelector(`a[href="openchamber://session/${sessionId}"]`)?.dispatchEvent(sessionClick);
        });
        expect(useUIStore.getState().pendingFileFocusPath).toBe(filePath);
        expect(open.mock.calls[0]?.[0]).toBe('https://example.com/path');
        expect(sessionClick.defaultPrevented).toBe(true);
        expect(useSessionUIStore.getState().currentSessionId).toBe(sessionId);
      } finally {
        open.mockRestore();
        await act(() => useSessionUIStore.getState().setCurrentSession(null));
      }
    }
    if (messageId.startsWith('bareLinks')) {
      const oracle = reactHost.querySelector('[data-markdown-content]');
      for (const root of [view.element, oracle]) {
        const links = Array.from(root?.querySelectorAll('a') ?? [], (a) => [a.textContent, a.getAttribute('href')]);
        expect(links).toEqual([
          ['en.wikipedia.org/wiki/Україна?lang=uk#Історія', `https://en.wikipedia.org/wiki/${encodeURIComponent('Україна')}?lang=uk#${encodeURIComponent('Історія')}`],
          ['models.dev', 'https://models.dev'],
          ['named', 'https://example.com/path'],
        ]);
        expect(root?.querySelectorAll('[data-message-image-export-exclude] use[href="#oc-global"]')).toHaveLength(1);
        expect(root?.querySelector('img')).toBeNull();
      }
    }
    if (messageId.startsWith('widgets')) {
      const [island] = hub.getSnapshot();
      expect(island.node).toBe(view.element);
      expect(island.element.type).toBe(NativeMarkdownIslands);
      if (!React.isValidElement<React.ComponentProps<typeof NativeMarkdownIslands>>(island.element)) throw new Error('Invalid island');
      expect(island.element.props.state.presentation.directory).toBe('/project');
      expect(island.element.props.entries.map(({ host }) => host.tagName)).toEqual(['DIV', 'DIV']);
      expect(view.element.querySelector('[data-oc-island] > [data-streamdown="table-wrapper"]')).not.toBeNull();
      expect(view.element.querySelector('[data-oc-island] [data-oc-media-label]')).not.toBeNull();
    }
    if (inlineWidgets) {
      const { useGuestBlockPopoverStore } = await import('@/lib/guests/block-popover');
      const widgetsOf = (root: Element | null) => Array.from(root?.querySelectorAll('[data-oc-inline-widget]') ?? [], (widget) => [widget.textContent, widget.querySelector('a')?.getAttribute('href')]);
      const oracle = reactHost.querySelector('[data-markdown-content]');
      const { useInlineWidgetContentStore } = await import('@/lib/guests/inline-widget-content');
      const answered = () => [...useInlineWidgetContentStore.getState().content.values()].some((entry) => entry.state === 'ready');
      await act(() => new Promise<void>((resolve) => {
        if (answered()) return resolve();
        const stop = useInlineWidgetContentStore.subscribe(() => { if (answered()) { stop(); resolve(); } });
      }));
      compare();
      for (const root of [view.element, oracle]) {
        expect(widgetsOf(root)).toEqual([
          ['#4', 'https://github.com/o/r/pull/4'],
          ['#5', 'https://github.com/o/r/pull/5/files?w=1#top'],
          ['Build #1234passed', 'https://ci.example.test/runs/1234'],
        ]);
        expect(root?.querySelector('a[href="https://github.com/o/r/issues/6"]')?.closest('[data-oc-inline-widget]')).toBeNull();
      }
      const widget = view.element.querySelectorAll<HTMLElement>('[data-oc-inline-widget] a')[1];
      const open = spyOn(browser, 'open').mockImplementation(() => null);
      try {
        const modified = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
        await act(async () => { widget?.dispatchEvent(modified); });
        expect(useGuestBlockPopoverStore.getState().request).toBeNull();
        const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
        await act(async () => { widget?.dispatchEvent(plain); });
        expect(plain.defaultPrevented).toBe(true);
        expect(useGuestBlockPopoverStore.getState().request).toMatchObject({
          guestId: 'prs', block: { name: 'PrCard', entry: 'blocks/pr.html' }, args: { url: 'https://github.com/o/r/pull/5/files' },
          link: { url: 'https://github.com/o/r/pull/5/files?w=1#top' }, anchor: widget,
        });
      } finally {
        open.mockRestore();
        useGuestBlockPopoverStore.getState().close();
      }
    }
    if (guestLinks) {
      const { useInputStore } = await import('@/sync/input-store');
      const identifier = view.element.querySelector('[data-oc-guest-link]');
      expect(identifier?.textContent).toBe('DEMO-42');
      expect(identifier?.closest('[data-oc-island]')).toBeNull();
      identifier?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(useInputStore.getState().pendingGuestIssue?.id).toBe('DEMO-42');
    }
  } finally {
    await act(() => { portals.render(null); react.render(null); });
    view.dispose();
    if (guestLinks || inlineWidgets) useGuestsStore.setState({ guests: originalGuests });
  }
}

test('user Markdown keeps HTML and character references literal', () => fixture('user', 'I typed <b>text</b> and &amp; with `a<b`.', false));
test('guest identifiers have identical presentation and native keyboard activation', () => fixture('guest', 'Open DEMO-42 with `DEMO-43`.', false));
const widgetSource = 'See https://github.com/o/r/pull/4 and [the fix](https://github.com/o/r/pull/5/files?w=1#top), not https://github.com/o/r/issues/6.\n\nBuild https://ci.example.test/runs/1234 ran.';
test('inline widgets draw the same in both renderers once settled and a plain click runs the widget action', () => fixture('widget-static', widgetSource, false));
test('inline widgets stay plain links while streaming and draw when the reply settles', () => fixture('widget-live', widgetSource, true));

for (const [name, source] of Object.entries(corpus)) {
  test(`${name}: static Markdown matches React`, () => fixture(`${name}-static`, source, false));
  test(`${name}: streamed Markdown matches React through settlement`, () => fixture(`${name}-live`, source, true));
}

test('streaming preserves already displayed blocks and ignores a shorter update', () => {
  const view = new Native.NativeMarkdownView({ messageId: 'identity', theme, enableFileReferences: false }, new IslandHub());
  try {
    const initial = 'First.\n\nSecond.';
    const longer = initial + '\n\nThird.\n\nFourth.';
    view.update(initial, true);
    const first = view.element.querySelector('[data-oc-markdown-block]');
    const paragraph = first?.querySelector('p');
    const second = view.element.querySelectorAll('p')[1];
    expect(view.update(longer, true)).toBe(true);
    expect(view.element.querySelector('[data-oc-markdown-block]')).toBe(first);
    expect(first?.querySelector('p')).toBe(paragraph);
    expect(view.element.querySelectorAll('p')[1]).toBe(second);
    const blocks = Array.from(view.element.querySelectorAll<HTMLElement>('[data-oc-markdown-block]'));
    expect(blocks.map((block) => block.textContent)).toEqual(['First.', 'Second.', 'Third.', 'Fourth.']);
    expect(blocks.every((block) => !block.className && !block.getAttribute('style'))).toBe(true);
    expect(view.update(initial, true)).toBe(false);
    expect(view.element.textContent).toBe('First.Second.Third.Fourth.');
    view.update(longer, false);
    expect(view.element.querySelector('[data-oc-markdown-block]')).toBe(first);
    view.update('First.\n\n\u200b\n\n\u200b\n\nFourth.', false);
    const last = view.lastBlock;
    view.update('First.\n\n\u200b\n\nThird.\n\nFourth.', true);
    expect(view.element.textContent).toBe('First.Third.Fourth.');
    expect(view.lastBlock).toBe(last);
    view.update('\u200b\n\n\u200b\n\nThird.\n\nFourth.', false);
    view.update(longer, true);
    expect(view.element.textContent).toBe('First.Second.Third.Fourth.');
    expect(view.lastBlock).toBe(last);
  } finally {
    view.dispose();
  }
});

test('appending to an open code fence keeps earlier line nodes and the code controls', async () => {
  const hub = new IslandHub();
  const view = new Native.NativeMarkdownView({ messageId: 'fence-live', directory, theme }, hub);
  nativeHost.replaceChildren(view.element);
  const draw = (content: string) => act(async () => {
    view.update(content, true);
    hub.commit();
  });
  const body = () => view.element.querySelector('[data-streamdown="code-block-body"] code');
  const controls = () => view.element.querySelector('[data-streamdown="code-block"] > .pointer-events-none');
  try {
    await draw('Intro\n\n```ts\nconst a = 1;\nconst b = 2;');
    const code = body();
    const lines = Array.from(code?.children ?? []);
    const strip = controls();
    expect(lines).toHaveLength(2);
    await draw('Intro\n\n```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;');
    expect(body() === code).toBe(true);
    expect(lines.every((line, index) => body()?.children[index] === line)).toBe(true);
    expect(body()?.children).toHaveLength(3);
    expect(controls() === strip).toBe(true);
    expect(code?.closest('[data-oc-code-source]')?.getAttribute('data-oc-code-source')).toBe('const a = 1;\nconst b = 2;\nconst c = 3;');
    const clipboard = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    try {
      await act(async () => strip?.querySelectorAll('button')[1]?.click());
      expect(clipboard.mock.calls).toEqual([['const a = 1;\nconst b = 2;\nconst c = 3;']]);
      expect(hub.getSnapshot()).toHaveLength(0);
    } finally {
      clipboard.mockRestore();
    }
  } finally {
    view.dispose();
  }
});

test('only a settled nonempty runnable reply renders Run and its stored output', async () => {
  const { IslandHost } = await import('../IslandHost');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { createWebAPIs } = await import('../../../../../../../web/src/api/index');
  const { replyCommandNote } = await import('@/lib/opencode/reply-command');
  await import('../../../markdown/ReplyCommand');
  const hub = new IslandHub();
  const view = new Native.NativeMarkdownView({ messageId: 'runnable', sessionId, directory, theme }, hub);
  const source = '```sh\nprintf example\n```\n\n```sh\n\n```';
  const controls = () => view.element.querySelector('[data-streamdown="code-block-actions"]');
  const store = sync.childStores.ensureChild(directory);
  const { message } = store.getState();
  const base = { sessionID: sessionId, time: { created: 1 } };
  store.setState({ message: { ...message, [sessionId]: [
    { ...base, id: 'note', role: 'synthetic', ...replyCommandNote({ replyMessageID: 'runnable', command: 'printf example', shellMessageID: 'shell', continuationID: 'more' }) },
    { ...base, id: 'shell', role: 'shell', shellID: 'sh_test', command: 'printf example', status: 'exited', exit: 0,
      output: { output: 'example', cursor: 7, size: 7, truncated: false } },
  ] } });
  try {
    nativeHost.replaceChildren(view.element);
    await act(async () => portals.render(<Providers><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <ThemeSystemProvider>
        <Renderer.MarkdownContent content={source} directory={directory} mode="static" uiBlocks settled sessionId={sessionId} messageId="runnable" />
        <IslandHost hub={hub} />
      </ThemeSystemProvider>
    </RuntimeAPIContext.Provider></Providers>));
    view.update(source, true);
    hub.commit();
    expect(hub.getSnapshot()).toHaveLength(0);
    const copy = controls()?.lastElementChild;
    await act(async () => { view.update(source, false); hub.commit(); });
    expect(hub.getSnapshot()).toHaveLength(1);
    expect(view.element.querySelectorAll('[data-reply-command-run]')).toHaveLength(1);
    expect(controls()?.querySelector('[data-reply-command-run]')).toBeTruthy();
    const body = view.element.querySelector('[data-streamdown="code-block-body"]');
    const output = body?.nextElementSibling?.querySelector('[data-reply-command-output]');
    expect(output?.textContent).toContain('example');
    const oracleActions = islandRoot.querySelector('[data-streamdown="code-block-actions"]');
    const oracleOutput = islandRoot.querySelector('[data-reply-command-output]');
    const nativeActions = controls();
    if (!oracleActions || !oracleOutput || !nativeActions || !output) throw new Error('Missing runnable fence content');
    expect(normalized(nativeActions)).toEqual(normalized(oracleActions));
    expect(normalized(output)).toEqual(normalized(oracleOutput));
    expect(controls()?.lastElementChild === copy).toBe(true);
  } finally {
    await act(async () => { view.dispose(); hub.commit(); portals.render(null); });
    store.setState({ message });
  }
  expect(hub.getSnapshot()).toHaveLength(0);
});

test('a confirmed file reference in an otherwise plain fence opens by keyboard', async () => {
  const { IslandHost } = await import('../IslandHost');
  const { useUIStore } = await import('@/stores/useUIStore');
  const hub = new IslandHub();
  const view = new Native.NativeMarkdownView({ messageId: 'file-fence', directory, theme }, hub);
  const previous = useUIStore.getState().pendingFileFocusPath;
  try {
    nativeHost.replaceChildren(view.element);
    await act(async () => {
      portals.render(<Providers><IslandHost hub={hub} /></Providers>);
      view.update(`\`\`\`text\n${filePath}\n\`\`\``, false);
      hub.commit();
    });
    const ref = view.element.querySelector('[data-openchamber-file-link="true"]');
    expect(ref?.getAttribute('tabindex')).toBe('0');
    useUIStore.setState({ pendingFileFocusPath: null });
    await act(async () => ref?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(useUIStore.getState().pendingFileFocusPath).toBe(filePath);
  } finally {
    await act(async () => { view.dispose(); hub.commit(); portals.render(null); });
    useUIStore.setState({ pendingFileFocusPath: previous });
  }
});

test('a tapped file link on the phone looks up its short path only after the tap', async () => {
  const { IslandHost } = await import('../IslandHost');
  const { useUIStore } = await import('@/stores/useUIStore');
  const surface = window.__OPENCHAMBER_SURFACE__;
  const previous = useUIStore.getState().pendingFileFocusPath;
  const hub = new IslandHub();
  window.__OPENCHAMBER_SURFACE__ = 'mobile';
  const view = new Native.NativeMarkdownView({ messageId: 'tapped-link', directory, theme }, hub);
  const fetched = spyOn(globalThis, 'fetch');
  let earlierCalls = 0;
  const fileRequests = () => fetched.mock.calls.slice(earlierCalls).map(([request]) => String(request instanceof Request ? request.url : request)).filter((url) => /\/api\/fs\/(?:stat|find-by-name)/.test(url));
  try {
    nativeHost.replaceChildren(view.element);
    useUIStore.setState({ pendingFileFocusPath: null });
    earlierCalls = fetched.mock.calls.length;
    await act(async () => {
      portals.render(<Providers><IslandHost hub={hub} /></Providers>);
      view.update('Read [intro](scripts/intro.md) first.', false);
      hub.commit();
    });
    expect(fileRequests()).toEqual([]);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    const fileOpened = new Promise<void>((resolve) => {
      const unsubscribe = useUIStore.subscribe((state) => {
        if (state.pendingFileFocusPath === null) return;
        unsubscribe();
        resolve();
      });
    });
    await act(async () => {
      view.element.querySelector('a')?.dispatchEvent(click);
      await fileOpened;
    });
    expect(click.defaultPrevented).toBe(true);
    expect(useUIStore.getState().pendingFileFocusPath).toBe(introPath);
  } finally {
    window.__OPENCHAMBER_SURFACE__ = surface;
    await act(async () => { view.dispose(); hub.commit(); portals.render(null); });
    useUIStore.setState({ pendingFileFocusPath: previous });
  }
});

test('a desktop file download link in a native row saves through the runtime files API', async () => {
  const { IslandHost } = await import('../IslandHost');
  const { registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
  const saved: Array<{ path: string; options: unknown }> = [];
  const unavailable = (name: string): never => {
    throw new Error(`Unexpected runtime capability: ${name}`);
  };
  const apis: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal(): never { return unavailable('terminal'); },
    get git(): never { return unavailable('git'); },
    get settings(): never { return unavailable('settings'); },
    get permissions(): never { return unavailable('permissions'); },
    get notifications(): never { return unavailable('notifications'); },
    get sourceControl(): never { return unavailable('sourceControl'); },
    files: {
      listDirectory: () => unavailable('listDirectory'),
      createDirectory: () => unavailable('createDirectory'),
      search: () => unavailable('search'),
      downloadFile: async (path, options) => { saved.push({ path, options }); },
    },
  };
  const hub = new IslandHub();
  const view = new Native.NativeMarkdownView({ messageId: 'download-link', directory, theme }, hub);
  const previousElectron = Object.getOwnPropertyDescriptor(window, '__OPENCHAMBER_ELECTRON__');
  const download = '/api/fs/raw?path=C%3A%5Ctmp%5Creport.md&download=true&allowOutsideWorkspace=true';
  const click = async () => {
    const link = view.element.querySelector('a');
    if (!link) throw new Error('Missing rendered download link');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(() => {
      registerRuntimeAPIs(apis);
      try {
        link.dispatchEvent(event);
      } finally {
        registerRuntimeAPIs(null);
      }
    });
    return event.defaultPrevented;
  };
  try {
    nativeHost.replaceChildren(view.element);
    await act(async () => {
      portals.render(<Providers><IslandHost hub={hub} /></Providers>);
      view.update(`[Download the report](${download})`, false);
      hub.commit();
    });
    expect(await click()).toBe(false);
    expect(saved).toEqual([]);

    Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
    expect(await click()).toBe(true);
    expect(saved).toEqual([{ path: 'C:\\tmp\\report.md', options: { allowOutsideWorkspace: true, directory } }]);
  } finally {
    if (previousElectron) Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', previousElectron);
    else Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
    await act(async () => { view.dispose(); hub.commit(); portals.render(null); });
  }
});

test('native fence buttons match React copy and wrap and delegate their tooltips', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const harness = new ParityHarness(sessionId, directory);
  const view = new Native.NativeMarkdownView({ messageId: 'action-parity', directory, theme }, harness.hub);
  const source = '```ansi\n\x1b[31mred\x1b[0m\n\n  indented\n```';
  const originalWrap = useUIStore.getState().codeBlockLineWrap;
  const clipboard = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const buttons = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLButtonElement>('[data-streamdown="code-block-actions"] > button'));
  const [oracleStrip, nativeStrip] = [document.createElement('div'), document.createElement('div')];
  const compare = (oracle: HTMLElement) => {
    const native = buttons(view.element);
    expect(native.map((button) => button.dataset.rowTooltip)).toEqual(native.map((button) => button.getAttribute('aria-label')));
    oracleStrip.replaceChildren(...buttons(oracle).map((button) => button.cloneNode(true)));
    nativeStrip.replaceChildren(...native.map((button) => button.cloneNode(true)));
    for (const button of buttons(view.element)) expect(button.closest('[data-oc-island]') === null).toBe(true);
    for (const button of nativeStrip.children) button.removeAttribute('data-row-tooltip');
    expect(normalized(nativeStrip)).toEqual(normalized(oracleStrip));
  };
  try {
    useUIStore.getState().setCodeBlockLineWrap(false);
    harness.native.append(view.element);
    await harness.render(<Renderer.MarkdownContent content={source} directory={directory} mode="static" />);
    await harness.commit(() => view.update(source, false));
    const oracle = document.querySelector<HTMLElement>('[data-parity-oracle]');
    if (!oracle) throw new Error('React Markdown did not mount');
    const [wrap, copy] = buttons(view.element);
    const [oracleWrap, oracleCopy] = buttons(oracle);
    await act(async () => { oracleCopy?.click(); copy?.click(); });
    expect(clipboard.mock.calls).toEqual([['\x1b[31mred\x1b[0m\n\n  indented'], ['\x1b[31mred\x1b[0m\n\n  indented']]);
    expect(copy?.querySelector('use')?.getAttribute('href')).toBe('#oc-check');
    await act(async () => wrap?.click());
    expect(useUIStore.getState().codeBlockLineWrap).toBe(true);
    expect(oracleWrap?.getAttribute('aria-pressed')).toBe('true');
    expect(view.element.querySelector('[data-oc-code-source]')?.getAttribute('data-code-wrap')).toBe('true');
    expect(buttons(view.element)[0] === wrap).toBe(true);
    compare(oracle);
    expect(harness.hub.getSnapshot()).toHaveLength(0);
  } finally {
    clipboard.mockRestore();
    view.dispose();
    await harness.dispose();
    useUIStore.getState().setCodeBlockLineWrap(originalWrap);
  }
});
