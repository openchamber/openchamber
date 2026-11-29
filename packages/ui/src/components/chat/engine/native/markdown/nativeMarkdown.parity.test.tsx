import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { OpenCode } from '@opencode/client';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { GuestLinkRule } from '@/lib/guests/links';
import type { SyncSystem } from '@/sync/sync-runtime-context';
import { IslandHub } from '../islandHub';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  HTMLAnchorElement: browser.HTMLAnchorElement, Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  Event: browser.Event, MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent,
  Range: browser.Range, XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver,
  ResizeObserver: browser.ResizeObserver, requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
Object.defineProperty(globalThis, 'customElements', { configurable: true, value: browser.customElements });
const theme = getDefaultTheme(false);
const directory = '/project';
const filePath = '/project/src/file.ts';
const sessionId = 'ses_example';

let Native: typeof import('./nativeMarkdown');
let Renderer: typeof import('../../../MarkdownRendererImpl');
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
    if (url.pathname === '/api/fs/find-by-name') return Response.json({ paths: [] });
    if (url.pathname === '/api/location') return Response.json({ directory, project: { directory } });
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/home/test' });
    if (url.pathname === '/api/config/settings') return Response.json({});
    if (url.pathname === '/api/session') return Response.json({ data: [] });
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
  widgets: '| Name | Count |\n| --- | ---: |\n| [`id`](https://example.com) | 1 |\n\n![remote](https://example.com/snapshot.png)',
  math: 'Inline \\(x^2 + 1\\) is here.\n\n\\[\n\\sqrt{\\frac{a}{b}}=2,\\quad\\overrightarrow{AB}\n\\]',
  script: '漢字**强调**と~~日本語~~。\n\nهذا نص عربي مع TypeScript\n\nשלום **עולם**',
  raw: 'Raw <b>text</b> and [<i>link</i>](./page).\n\n<div>Another bit.</div>\n\n\u200B\n\n\u2060',
  long: `A long message ${'with a repeated phrase '.repeat(1800)}ends here.\n\n\u200B`,
  invisible: '\u200B\n\n\u2060',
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
  const { useGuestsStore } = await import('@/lib/guests/store');
  const originalGuests = useGuestsStore.getState().guests;
  if (guestLinks) useGuestsStore.setState({
    guests: [{ id: 'tasks', name: 'Tasks', icon: 'task', capabilities: { requested: ['links'], granted: ['links'] } }],
  });
  const view = new Native.NativeMarkdownView({ messageId, directory, theme, enableFileReferences, user, guestLinks }, hub);
  nativeHost.replaceChildren(view.element);
  const draw = async (content: string, live: boolean) => {
    await act(async () => {
      view.update(content, live);
      hub.commit();
      react.render(<Providers>{user ? (
        <Renderer.SimpleMarkdownRenderer content={content} literalText singleTilde={false} disableLinkSafety enableFileReferences={false} />
      ) : (
        <Renderer.MarkdownRenderer content={content} messageId={messageId} isAnimated={false}
          isStreaming={live} enableFileReferences={enableFileReferences} guestLinks={guestLinks} />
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
    }
    await draw(source, false);
    compare();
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
    if (guestLinks) useGuestsStore.setState({ guests: originalGuests });
  }
}

test('user Markdown keeps HTML and character references literal', () => fixture('user', 'I typed <b>text</b> and &amp; with `a<b`.', false));
test('guest identifiers have identical presentation and native keyboard activation', () => fixture('guest', 'Open DEMO-42 with `DEMO-43`.', false));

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
    const entering = Array.from(view.element.querySelectorAll('.oc-md-block-enter'));
    expect(entering.map((block) => block.textContent)).toEqual(['Third.', 'Fourth.']);
    expect(entering[1]?.getAttribute('style')).toContain('55ms');
    expect(view.update(initial, true)).toBe(false);
    expect(view.element.textContent).toBe('First.Second.Third.Fourth.');
    view.update(longer, false);
    expect(view.element.querySelector('.oc-md-block-enter')).toBe(entering[0]);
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
    expect(body()).toBe(code);
    expect(Array.from(body()?.children ?? []).slice(0, 2)).toEqual(lines);
    expect(body()?.children).toHaveLength(3);
    expect(controls()).toBe(strip);
    expect(code?.closest('[data-oc-code-source]')?.getAttribute('data-oc-code-source')).toBe('const a = 1;\nconst b = 2;\nconst c = 3;');
  } finally {
    view.dispose();
  }
});
