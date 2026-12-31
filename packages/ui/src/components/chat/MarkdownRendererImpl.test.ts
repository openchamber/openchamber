import { afterAll, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getDefaultTheme } from '@/lib/theme/themes';
import { legacyChatQuoteAnchor, resolveChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import type { ToolPopupContent } from './message/types';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  HTMLAnchorElement: browser.HTMLAnchorElement, Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  Event: browser.Event, MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent,
  Range: browser.Range,
  XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver, ResizeObserver: browser.ResizeObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser) });
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
Object.defineProperty(globalThis, 'customElements', { configurable: true, value: browser.customElements });
const state = { codeBlockLineWrap: false, tableCellWrap: true, copyMessagesAsPlainText: false, mermaidRenderingMode: 'svg', isImagePreviewOpen: false, setImagePreviewOpen: (open: boolean) => { state.isImagePreviewOpen = open; }, setCodeBlockLineWrap: () => undefined, setTableCellWrap: () => undefined, openContextFile: (_directory: string, _path: string) => undefined, openContextFileAtLine: (_directory: string, _path: string, _line: number, _column: number) => undefined };
mock.module('@/stores/useUIStore', () => ({ useUIStore: Object.assign((select: (value: typeof state) => never) => select(state), { getState: () => state, subscribe: () => () => undefined }), normalizeContextPanelDirectoryKey: (value: string) => value }));
mock.module('@/lib/router/openSessionFromRoute', () => ({
  openSession: async () => undefined,
  openSessionLink: async () => undefined,
}));
mock.module('@/hooks/useEffectiveDirectory', () => ({ useEffectiveDirectory: () => '/project', useChatColumnDirectory: () => '/project', useVisibleDirectory: () => '/project', resolveEffectiveDirectory: () => '/project' }));
// Its hooks pull in the session side panel and the stores behind it; these tests draw no tracker chips.
mock.module('@/components/sourceBoard/openTrackerItem', () => ({
  trackerTargetOfUrl: () => null,
  repositoryUrlOfItemLink: () => null,
  isSameRepositoryItemLink: (left: string, right: string) => left === right,
  trackerItemLabel: () => null,
  wasTrackerItemRequested: () => false,
  settleTrackerItemRequest: () => undefined,
  useShowTrackerItem: () => null,
  useOpenProjectOnBoard: () => null,
  useOpenTrackerItem: () => () => undefined,
}));
mock.module('@/hooks/useRuntimeAPIs', () => ({ useRuntimeAPIs: () => ({ runtime: { isVSCode: false }, editor: undefined }) }));
const openedLinks: string[] = [];
mock.module('./useOpenChatLink', () => ({ useOpenChatLink: () => (href: string) => { openedLinks.push(href); } }));
let currentTheme = getDefaultTheme(false);
mock.module('@/contexts/useThemeSystem', () => ({ useOptionalThemeSystem: () => ({ currentTheme }), useThemeSystem: () => ({ currentTheme }) }));
mock.module('./message/FadeInOnReveal', () => ({ FadeInOnReveal: ({ children }: { children: React.ReactNode }) => children }));

let Renderer: typeof import('./MarkdownRendererImpl');
let I18nProvider: typeof import('@/lib/i18n')['I18nProvider'];
let root: Root;
const host = document.createElement('div');
beforeAll(async () => {
  Renderer = await import('./MarkdownRendererImpl');
  I18nProvider = (await import('@/lib/i18n')).I18nProvider;
  document.body.append(host);
  root = createRoot(host);
});
afterAll(async () => { await act(() => root?.unmount()); browser.happyDOM.abort(); });
const render = async (content: string, isStreaming = false, allowRawHtml = false, hostsDiagramPreview = false) => {
  await act(async () => {
    root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.SimpleMarkdownRenderer, { content, allowRawHtml, enableFileReferences: false, hostsDiagramPreview })));
  });
  void isStreaming;
};

test('chat prose resolves each paragraph, list item and quote by most of its words', async () => {
  await render('- **nao** — رخصة Apache 2.0 مفتوحة المصدر\n- Run the tests first\n- 42\n\n> Lightdash بيان مفتوح المصدر مبني على dbt\n\nThe Arabic label is مرحبا, and this paragraph is English.');
  expect(Array.from(host.querySelectorAll('li'), (item) => item.getAttribute('dir'))).toEqual(['rtl', 'ltr', 'auto']);
  expect(host.querySelector('ul')?.getAttribute('dir')).toBeNull();
  expect(host.querySelector('blockquote')?.getAttribute('dir')).toBe('rtl');
  expect(Array.from(host.querySelectorAll('p'), (paragraph) => paragraph.getAttribute('dir'))).toContain('ltr');
});

test('renders semantic Markdown through native Streamdown code and table components', async () => {
  await render('**bold**\n\n`inline`\n\n```text\nfirst\nsecond\n```\n\n| name | value |\n| --- | --- |\n| [link](https://example.com) | 2 |');
  expect(host.querySelector('[data-streamdown="code-block"]')).not.toBeNull();
  expect(host.querySelector('[data-streamdown="inline-code"]')?.textContent).toBe('inline');
  expect(host.querySelector('strong')?.textContent).toBe('bold');
  expect(host.querySelector('table a')?.getAttribute('href')).toBe('https://example.com');
  const tableWrapper = host.querySelector('[data-streamdown="table-wrapper"]');
  expect(host.querySelectorAll('[data-streamdown="table-wrapper"]').length).toBe(1);
  expect(tableWrapper?.firstElementChild?.getAttribute('data-streamdown')).toBe('table-controls');
  expect(tableWrapper?.firstElementChild?.classList.contains('justify-end')).toBe(true);
  expect(tableWrapper?.lastElementChild?.querySelector('table')).not.toBeNull();
  expect(Array.from(host.querySelector('pre code')?.children ?? []).map((line) => line.textContent).join('\n')).toBe('first\nsecond');
  expect(host.querySelector('[data-oc-code-source]')?.getAttribute('data-oc-code-source')).toBe('first\nsecond');
});

test('each table wrapper follows its content direction', async () => {
  await render('| الاسم | القيمة |\n| --- | --- |\n| واحد | اثنان |\n\n| Name | Value |\n| --- | --- |\n| one | two |\n\n| 1 | 2 |\n| --- | --- |\n| 3 | 4 |');
  expect(Array.from(host.querySelectorAll('[data-streamdown="table-wrapper"]'), (wrapper) => wrapper.getAttribute('dir'))).toEqual(['rtl', 'ltr', 'ltr']);
});

test('legacy quotes cross prose and fenced code in the application renderer', async () => {
  for (const language of ['js', 'JS', '']) {
    const markdown = `Before\n\n\`\`\`${language}\nconst x=1;\n\`\`\`\n\nAfter`;
    await render(markdown);
    const content = host.querySelector('[data-markdown-content]')!;
    const anchor = legacyChatQuoteAnchor(markdown);
    expect(anchor.text).toBe(content.textContent?.trim());
    expect(resolveChatQuoteAnchor(content, anchor)?.toString()).toBe(anchor.text);
  }
});

test('invisible-only blocks leave no paragraphs or arrival wrappers in either render mode', async () => {
  const visible = 'Family: 👨‍👩‍👧, Persian: می‌خواهم';
  for (const mode of ['streaming', 'static'] as const) {
    const draw = (content: string, live = false) => act(async () => root.render(
      React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, {
        content, mode, isStreaming: live, settled: !live, enableFileReferences: false,
      }))));
    await draw(`Done.\n\n\u200B\n\n\u200C\u200D\n\n${visible}`, mode === 'streaming');
    expect(Array.from(host.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Done.', visible]);
    for (const block of host.querySelectorAll('[data-oc-markdown-block]')) {
      expect(block.textContent?.length).toBeGreaterThan(0);
    }
    for (const content of ['\u200B', '\uFEFF\n', '\u200B\n\n\u2060']) {
      await draw(content, mode === 'streaming');
      expect(host.querySelectorAll('p, [data-oc-markdown-block]').length).toBe(0);
    }
    await draw('\u200B\nHello');
    expect(host.querySelector('p')?.textContent).toBe('\u200B\nHello');
    await draw('```text\n\u200B\n```');
    expect(host.querySelector('pre code')?.textContent).toBe('\u200B');
    await draw('Done.\n\n\u200B', true);
    await draw('Done.\n\n\u200B\nVisible tail', false);
    expect(Array.from(host.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Done.', '\u200B\nVisible tail']);
  }
});

test('invisible-block filtering preserves BOM-prefixed text and filters reparsed disclosure suffixes', async () => {
  for (const mode of ['static', 'streaming'] as const) {
    const draw = (content: string) => act(async () => root.render(
      React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, {
        content, mode, settled: true, enableFileReferences: false,
      }))));
    await draw('\uFEFFX');
    expect(host.querySelector('p')?.textContent).toBe('X');
    await draw('\uFEFFDone.\n\n\u200B');
    expect(Array.from(host.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Done.']);
    await draw('<details><summary>S</summary>Body</details>\n\u200B\n\nAfter');
    expect(host.querySelector('details summary')?.textContent).toBe('S');
    expect(host.querySelector('details p')?.textContent).toBe('Body');
    expect(Array.from(host.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Body', 'After']);
    await draw('<details><summary>S</summary>Body</details>\uFEFFX\n\nAfter');
    expect(Array.from(host.querySelectorAll('p')).map((p) => p.textContent)).toEqual(['Body', 'X', 'After']);
    for (const block of host.querySelectorAll('[data-oc-markdown-block]')) {
      expect(block.textContent?.length).toBeGreaterThan(0);
    }
  }
});

test('file navigation respects disabling, stream settlement and selection-ending clicks', async () => {
  const open = spyOn(state, 'openContextFile');
  const content = '[file](/outside/report.ts) and `/outside/inline.ts`\n\n```text\n/outside/code.ts\n```';
  const draw = (enabled: boolean, settled: boolean) => act(() => root.render(React.createElement(I18nProvider, null,
    React.createElement(Renderer.MarkdownContent, { content, directory: '/project', enableFileReferences: enabled, settled }))));
  try {
    for (const [enabled, settled] of [[false, true], [true, false]]) {
      await draw(enabled, settled);
      const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
      host.querySelector('a')?.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(open.mock.calls).toHaveLength(0);
    }
    await draw(true, true);
    const targets = host.querySelectorAll<HTMLElement>('a, code[data-openchamber-file-ref], pre [data-openchamber-file-ref]');
    expect(targets.length).toBe(3);
    for (const target of targets) {
      const range = document.createRange();
      range.selectNodeContents(target);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
      target.click();
      expect(open.mock.calls).toHaveLength(0);
    }
    document.getSelection()?.removeAllRanges();
    host.querySelector<HTMLElement>('a')?.click();
    expect(open.mock.calls).toEqual([['/project', '/outside/report.ts']]);
  } finally {
    document.getSelection()?.removeAllRanges();
    open.mockRestore();
  }
});

test('a file:// folder link opens in the file manager in the desktop app only, as the Files tree reveal does (#5521)', async () => {
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const web = createWebAPIs();
  const revealed: string[] = [];
  const files = { ...web.files, revealPath: async (path: string) => { revealed.push(path); return { success: true }; } };
  const content = React.createElement(Renderer.MarkdownContent, { content: '[Open the test folder](file:///Users/me/some_path/)', directory: '/project', enableFileReferences: true, settled: true });
  // Electron reports the web platform and differs from a browser only by its shell.
  const surfaces = [['browser', 'web', false], ['vscode', 'vscode', false], ['desktop', 'web', true]] as const;
  try {
    for (const [surface, platform, electron] of surfaces) {
      Object.assign(window, { __OPENCHAMBER_ELECTRON__: electron ? { runtime: 'electron' } : undefined });
      const apis = { ...web, files, runtime: { ...web.runtime, platform } };
      await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(RuntimeAPIContext.Provider, { value: apis }, content))));
      const event = new window.MouseEvent('click', { bubbles: true, cancelable: true });
      host.querySelector('a')?.dispatchEvent(event);
      expect([surface, event.defaultPrevented]).toEqual([surface, electron]);
    }
    expect(revealed).toEqual(['/Users/me/some_path/']);
  } finally {
    Object.assign(window, { __OPENCHAMBER_ELECTRON__: undefined });
  }
});

test('remote media labels use chat navigation and retain modified-click defaults', async () => {
  openedLinks.length = 0;
  await render('![remote](https://example.com/image.png)');
  const anchor = host.querySelector('a');
  const plain = new window.MouseEvent('click', { bubbles: true, cancelable: true });
  anchor?.dispatchEvent(plain);
  expect(plain.defaultPrevented).toBe(true);
  expect(openedLinks).toEqual(['https://example.com/image.png']);
  const modified = new window.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  anchor?.dispatchEvent(modified);
  expect(modified.defaultPrevented).toBe(false);
  expect(openedLinks).toHaveLength(1);
});

test('unsafe links stay inert, bare URLs read LTR, icons sit before links and footnotes scroll in place', async () => {
  openedLinks.length = 0;
  await render('[bad](javascript:alert(1)) https://example.com/docs [named](https://example.com/page)\n\nNote[^1]\n\n[^1]: The note.');
  const anchors = Array.from(host.querySelectorAll('a'));
  const bad = anchors.find((anchor) => anchor.textContent === 'bad');
  expect(bad?.hasAttribute('href')).toBe(false);
  expect(bad?.hasAttribute('target')).toBe(false);
  const bare = anchors.find((anchor) => anchor.textContent === 'https://example.com/docs');
  expect(bare?.getAttribute('dir')).toBe('ltr');
  expect(anchors.find((anchor) => anchor.textContent === 'named')?.hasAttribute('dir')).toBe(false);
  // The frame starts with a local globe. No image request before visibility and policy checks.
  const favicon = bare?.previousElementSibling;
  expect(favicon?.getAttribute('data-message-image-export-exclude')).toBe('true');
  expect(favicon?.querySelector('use')?.getAttribute('href')).toBe('#oc-global');
  expect(favicon?.querySelector('img')).toBeNull();
  expect(bare?.querySelector('img')).toBeNull();
  const footnote = anchors.find((anchor) => anchor.getAttribute('href')?.startsWith('#'));
  const click = new window.MouseEvent('click', { bubbles: true, cancelable: true });
  footnote?.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  expect(openedLinks).toEqual([]);
});

test('a bare link takes the same way as a named one', async () => {
  openedLinks.length = 0;
  const url = 'https://github.com/openchamber/openchamber/pull/6206';
  await render(`${url} and [#6206](${url})`);
  for (const anchor of host.querySelectorAll('a')) {
    anchor.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  }
  expect(openedLinks).toEqual([url, url]);
});

test('a code block without a language is labelled text', async () => {
  await render('```\nplain\n```');
  expect(host.querySelector('[data-streamdown="code-block-header"]')?.textContent).toContain('text');
});

test('document images with a numeric width and height scale by their ratio; a height alone stays fixed', async () => {
  await render('<img src="https://example.com/a.png" width="1920" height="906"> <img src="https://example.com/b.png" height="28">', false, true);
  const [ratio, fixed] = Array.from(host.querySelectorAll('img'));
  expect(ratio?.style.aspectRatio.replace(/ /g, '')).toBe('1920/906');
  expect(ratio?.style.height).toBe('');
  expect(fixed?.style.height).toBe('28px');
});

test('whole-message plain copy retains Mermaid source after rich normalization', async () => {
  const { renderMarkdownForExport } = await import('./markdown/renderMarkdownForExport');
  const { serializeRenderedMarkdown } = await import('./markdown/selectionMarkdown');
  const source = 'graph TD\n  A[Start] --> B[End]';
  let output: HTMLElement | undefined;
  await act(async () => { output = await renderMarkdownForExport(`\`\`\`mermaid\n${source}\n\`\`\``, { purpose: 'copy' }); });
  expect(output?.querySelector('pre code')?.textContent).toBe(source);
  expect(output && serializeRenderedMarkdown(output, 'plain')).toBe(source);
});

test('code rows and selection preserve intentional trailing blank lines', async () => {
  const { serializeRenderedMarkdown } = await import('./markdown/selectionMarkdown');
  await render('```text\nfirst\n\n\n```');
  expect(Array.from(host.querySelectorAll('pre code > span'), (row) => row.textContent?.replace(/^\n$/, '')).join('\n')).toBe('first\n\n');
  expect(serializeRenderedMarkdown(host, 'markdown')).toContain('first\n\n```');
});

// Happy DOM doesn't deliver the initial container size after observe().
function observeTableSizes() {
  const original = globalThis.ResizeObserver;
  const pending = new Map<ResizeObserver, ResizeObserverCallback>();
  globalThis.ResizeObserver = class extends original {
    constructor(private readonly notify: ResizeObserverCallback) {
      super(notify);
    }
    observe() { pending.set(this, this.notify); }
    disconnect() { pending.delete(this); }
  };
  return {
    deliver: () => act(() => {
      for (const [observer, notify] of [...pending]) {
        pending.delete(observer);
        notify([], observer);
      }
    }),
    restore: () => { globalThis.ResizeObserver = original; },
  };
}

test('table columns preserve short content and allocate remaining width to long content', async () => {
  const sizes = observeTableSizes();
  const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const bounds = spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // A heading measured at min-content is as wide as its longest word.
    if (this.style.width === 'min-content') return new window.DOMRect(0, 0, 60, 30);
    const width = this.tagName === 'TH' || this.tagName === 'TD' ? this.textContent?.includes('long') ? 600 : 120 : 502;
    return new window.DOMRect(0, 0, width, 30);
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 502 });
  try {
    // The long heading breaks between its words, so its column stays at the
    // narrow minimum, plus the pixel a heading keeps against subpixel wrapping.
    await render('| long heading over short values | long |\n| --- | --- |\n| `id` | `long description` |');
    await sizes.deliver();
    expect(Array.from(host.querySelectorAll('col'), (col) => col.style.width)).toEqual(['121px', '379px']);
    expect(host.querySelector('td')?.style.getPropertyValue('--oc-table-code-wrap')).toBe('nowrap');
    expect(host.querySelector<HTMLElement>('td:last-child')?.style.getPropertyValue('--oc-table-code-wrap')).toBe('normal');
  } finally {
    sizes.restore();
    bounds.mockRestore();
    if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth);
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    await act(() => root.render(null));
  }
});

test('a streaming table is not measured until the reply settles', async () => {
  const sizes = observeTableSizes();
  const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 500 });
  let cellReadCount = 0;
  const bounds = spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.tagName === 'TD' || this.tagName === 'TH') cellReadCount += 1;
    return new window.DOMRect(0, 0, 120, 30);
  });
  const draw = (live: boolean) => act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, {
    content: '| a | b |\n| --- | --- |\n| 1 | 2 |', mode: 'streaming', isStreaming: live, enableFileReferences: false,
  }))));
  try {
    await draw(true);
    await sizes.deliver();
    const cellReads = () => cellReadCount;
    expect(cellReads()).toBe(0);
    expect(host.querySelector('table')?.getAttribute('data-oc-table-layout')).toBe('pending');
    await draw(false);
    await sizes.deliver();
    expect(cellReads()).toBeGreaterThan(0);
    expect(host.querySelector('table')?.getAttribute('data-oc-table-layout')).toBe('fixed');
  } finally {
    sizes.restore();
    bounds.mockRestore();
    if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth);
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    await act(() => root.render(null));
  }
});

test('cold image export renders different Pele diagrams with resolved colors', async () => {
  const { renderMarkdownForExport } = await import('./markdown/renderMarkdownForExport');
  let output: HTMLElement | undefined;
  await act(async () => {
    output = await renderMarkdownForExport('```mermaid\npie\n "One" : 1\n "Two" : 2\n```\n\n```mermaid\nflowchart TD\n A --> B\n```', { purpose: 'image' });
  });
  expect(output?.querySelectorAll('svg.pele')).toHaveLength(2);
  expect(output?.querySelector('svg.pele')?.outerHTML).not.toContain('var(--surface-foreground)');
});

test('legacy round nodes can include square brackets in labels', async () => {
  await render('```mermaid\nflowchart TD\n A(Your [Account]) --> B\n```');
  expect(host.querySelector('svg.pele')?.textContent).toContain('Your [Account]');
});

test('Mermaid preserves the view across themes and restores controls and ASCII copy', async () => {
  const code = 'sequenceDiagram\n  Start->>End: Hello';
  const content = `\`\`\`mermaid\n${code}\n\`\`\``;
  await render(content);
  const { loadMermaidRenderer } = await import('./markdown/mermaidRenderers');
  await act(async () => { await loadMermaidRenderer('svg', code); });
  const svg = host.querySelector('[data-streamdown="mermaid"] svg');
  expect(svg).not.toBeNull();
  expect(svg?.classList.contains('pele-sequence')).toBe(true);
  expect(svg?.textContent).toContain('End');
  const original = svg?.outerHTML;
  expect(original).toContain('var(--surface-foreground)');
  const toolbar = host.querySelector('[data-streamdown="mermaid-toolbar"]');
  // A row of its own above the diagram, never inside the block it would cover.
  expect(toolbar?.closest('[data-streamdown="mermaid-block"]')).toBeNull();
  expect(Array.from(toolbar?.querySelectorAll('button') ?? [], (button) => button.getAttribute('aria-label')))
    .toEqual(['Zoom in', 'Zoom out', 'Reset view', 'Copy', 'Download SVG']);

  // An early user action flushes the pending initial fit before the saved view.
  await act(async () => toolbar?.querySelectorAll<HTMLButtonElement>('button')[2]?.click());
  svg?.setAttribute('viewBox', '1 2 30 40');
  currentTheme = getDefaultTheme(true);
  await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.SimpleMarkdownRenderer, {
    content, enableFileReferences: false, className: 'theme-check',
  }))));
  expect(host.querySelector('[data-streamdown="mermaid"] svg')).toBe(svg);
  expect(svg?.getAttribute('viewBox')).toBe('1 2 30 40');

  const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  state.mermaidRenderingMode = 'ascii';
  try {
    await act(() => root.render(null));
    await render(content);
    await act(async () => { await loadMermaidRenderer('ascii', code); });
    const ascii = host.querySelector('[data-streamdown="mermaid-scroll"] > pre');
    expect(ascii?.textContent).toContain('Start');
    const copy = host.querySelector<HTMLButtonElement>('[data-streamdown="mermaid-toolbar"] button');
    await act(async () => copy?.click());
    expect(write.mock.calls.at(-1)?.[0]).toBe(ascii?.textContent);
    expect(copy?.getAttribute('aria-label')).toBe('Copied');
    expect(host.querySelector('[data-streamdown="mermaid-block"]')?.getAttribute('data-mermaid-render')).toBe('ascii');
  } finally {
    write.mockRestore();
    state.mermaidRenderingMode = 'svg';
    currentTheme = getDefaultTheme(false);
  }
});

test('updates safe raw HTML with identical source and retains disclosure identity', async () => {
  const source = '<details><summary>More</summary>Body</details>\n\n<img src="https://example.com/pixel.png" alt="remote">';
  await render(source, false, false);
  const details = host.querySelector('details');
  expect(details).not.toBeNull();
  if (details) details.open = true;
  await render(source, false, true);
  expect(host.querySelector('details') === details).toBe(true);
  expect(host.querySelector('details')?.open).toBe(true);
  // Documents explicitly permit remote images. Media readiness still owns mounting.
});

test('a heading tag in a disclosure summary renders as a heading with and without raw HTML', async () => {
  for (const allowRawHtml of [false, true]) {
    await render('<details><summary><h3>Findings `x`</h3></summary>\n\nBody\n</details>', false, allowRawHtml);
    const heading = host.querySelector('details > summary h3');
    expect(heading?.textContent).toBe('Findings x');
    expect(heading?.querySelector('code')?.textContent).toBe('x');
    expect(host.querySelector('details summary')?.textContent).not.toContain('<h3>');
    expect(host.querySelector('details p')?.textContent).toBe('Body');
  }
  await render('<details><summary>Plain <b>bold</b></summary>Body</details>', false, true);
  expect(host.querySelector('details summary h3, details summary h1')).toBeNull();
  expect(host.querySelector('details summary b')?.textContent).toBe('bold');
});

test('summary heading attributes do not turn the heading into text', async () => {
  for (const allowRawHtml of [false, true]) {
    await render('<details><summary><h2 align="center">Report</h2></summary>\n\nBody\n</details>', false, allowRawHtml);
    expect(host.querySelector('details > summary h2')?.textContent).toBe('Report');
    expect(host.querySelector('details > summary h2')?.hasAttribute('align')).toBe(false);
    expect(host.textContent).not.toContain('<');
  }
});

test('GitHub alerts render as titled callouts in both HTML modes and leave other quotes alone', async () => {
  for (const allowRawHtml of [false, true]) {
    await render('> [!WARNING]\n> Careful **now**\n\n> [!tip]\n>\n> Second\n\n> [!NOTE] trailing text\n\n> Plain quote', false, allowRawHtml);
    const quotes = Array.from(host.querySelectorAll('blockquote'));
    expect(quotes.map((quote) => quote.getAttribute('data-oc-alert'))).toEqual(['warning', 'tip', null, null]);
    expect(quotes[0].querySelector('[data-oc-alert-title]')?.textContent).toBe('Warning');
    expect(quotes[0].querySelector('p:not([data-oc-alert-title])')?.textContent).toBe('Careful now');
    expect(quotes[1].querySelector('[data-oc-alert-title]')?.textContent).toBe('Tip');
    expect(quotes[1].textContent).not.toContain('[!');
    expect(quotes[2].textContent).toContain('[!NOTE] trailing text');
  }
  await render('<blockquote data-oc-alert="warning">Forged</blockquote>', false, true);
  expect(host.querySelector('blockquote')?.hasAttribute('data-oc-alert')).toBe(false);
});

test('file preview preserves single-tilde strikethrough without an explicit parser option', async () => {
  await act(() => root.render(React.createElement(I18nProvider, null,
    React.createElement(Renderer.SimpleMarkdownRenderer, {
      content: '---\ntitle: Preview\n---\n\n~removed~ and ~~deleted~~',
      frontmatter: 'properties', allowRawHtml: true, enableFileReferences: false,
    }))));
  expect(Array.from(host.querySelectorAll('del')).map(node => node.textContent)).toEqual(['removed', 'deleted']);
});

test('single tildes stay literal in chat and strike in host-authored Markdown', async () => {
  const content = 'a ~removed~ b and ~~deleted~~ c';
  for (const singleTilde of [false, true, false]) {
    await act(() => root.render(React.createElement(I18nProvider, null,
      React.createElement(Renderer.SimpleMarkdownRenderer, { content, singleTilde, allowRawHtml: true, enableFileReferences: false }))));
    expect(Array.from(host.querySelectorAll('del')).map(node => node.textContent)).toEqual(
      singleTilde ? ['removed', 'deleted'] : ['deleted'],
    );
  }
});

test('chat exports preserve literal single tildes and double-tilde strikethrough', async () => {
  const { renderMarkdownForExport } = await import('./markdown/renderMarkdownForExport');
  for (const purpose of ['copy', 'image'] as const) {
    let output!: HTMLElement;
    await act(async () => { output = await renderMarkdownForExport('~literal~ and ~~deleted~~', { purpose }); });
    expect(output.textContent).toContain('~literal~');
    expect(Array.from(output.querySelectorAll('del')).map(node => node.textContent)).toEqual(['deleted']);
  }
});

test('item text links its repository references and leaves code, words and paths alone', async () => {
  const { githubLikeDescriptor, gitlabLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const github = { descriptor: githubLikeDescriptor(), origin: 'https://github.com', owner: 'acme', repo: 'app' };
  const draw = (content: string, repositoryLinks: typeof github) => act(async () => root.render(
    React.createElement(I18nProvider, null, React.createElement(Renderer.SimpleMarkdownRenderer, { content, allowRawHtml: true, enableFileReferences: false, repositoryLinks }))));
  const links = () => Array.from(host.querySelectorAll('a')).map((link) => [link.textContent, link.getAttribute('href')]);

  await draw('Fixes #12 and other/lib#3, thanks @octo-cat, see abc1234f.\n\nNot C#5, a@b.com, @scope/pkg, 1234567, defaced, `#9` or [#7](https://x.test/7).', github);
  expect(links()).toEqual([
    ['#12', 'https://github.com/acme/app/issues/12'],
    ['other/lib#3', 'https://github.com/other/lib/issues/3'],
    ['@octo-cat', 'https://github.com/octo-cat'],
    ['abc1234', 'https://github.com/acme/app/commit/abc1234f'],
    // GFM's own email link, never read as a mention.
    ['a@b.com', 'mailto:a@b.com'],
    ['#7', 'https://x.test/7'],
  ]);
  expect(host.querySelector('a[href$="/commit/abc1234f"] code')?.textContent).toBe('abc1234');
  // A host's own references draw without the favicon a pasted link gets.
  expect(host.querySelectorAll('a[data-oc-reference]')).toHaveLength(4);
  expect(host.querySelectorAll('[data-message-image-export-exclude] use[href="#oc-global"]')).toHaveLength(1);

  // An author's own inline link or code keeps its text; their markup cannot pass as a reference.
  await draw('Fixes <a href="https://x.test/12">#12</a>, <code>abc1234f</code> and <a data-oc-reference href="https://x.test/y">y</a> after #3', github);
  expect(links()).toEqual([
    ['#12', 'https://x.test/12'],
    ['y', 'https://x.test/y'],
    ['#3', 'https://github.com/acme/app/issues/3'],
  ]);
  expect(host.querySelector('a[href="https://x.test/y"]')?.hasAttribute('data-oc-reference')).toBe(false);

  await draw('MR !7 closes #4', { descriptor: gitlabLikeDescriptor(), origin: 'https://gitlab.example.com', owner: 'group', repo: 'app' });
  expect(links()).toEqual([
    ['!7', 'https://gitlab.example.com/group/app/-/merge_requests/7'],
    ['#4', 'https://gitlab.example.com/group/app/-/issues/4'],
  ]);
});

test('a suggestion fence in a review comment draws as a suggested change; elsewhere it stays code', async () => {
  const { MarkdownSuggestionContext } = await import('./markdown/markdownSuggestion');
  const content = 'Try this:\n\n```suggestion:-0+0\n  const c = 5;\n```';
  const draw = (excerpt: { startLine: number; lines: string[] } | null | undefined) => act(async () => root.render(
    React.createElement(I18nProvider, null, React.createElement(MarkdownSuggestionContext.Provider, { value: excerpt === undefined ? null : { excerpt } },
      React.createElement(Renderer.SimpleMarkdownRenderer, { content, allowRawHtml: true, enableFileReferences: false })))));

  await draw({ startLine: 12, lines: ['  const c = 4;'] });
  expect(host.querySelector('[data-streamdown="code-block-header"]')?.textContent).toBe('Suggested change');
  expect(host.querySelector('[data-language="diff"]')?.textContent).toContain('const c = 4;');
  // Copying takes the suggested code itself.
  expect(host.querySelector('[data-oc-code-source]')?.getAttribute('data-oc-code-source')).toBe('  const c = 5;');

  await draw(undefined);
  expect(host.querySelector('[data-streamdown="code-block-header"]')?.textContent).toBe('suggestion:-0+0');
  expect(host.querySelector('[data-language="diff"]')).toBeNull();
});

test('emoji shortcodes read as emoji in text, never in code, and unknown names stay', async () => {
  const { loadEmojiTable, mayHoldEmojiShortcode } = await import('@/lib/emoji/shortcodes');
  const { shortcodes: emojiShortcodes } = await loadEmojiTable();
  const content = 'Shipped :tada: :rocket: at 12:30:45 :not_an_emoji:\n\n`:tada:`';
  expect(mayHoldEmojiShortcode(content)).toBe(true);
  expect(mayHoldEmojiShortcode('at 12:30')).toBe(false);
  await act(async () => root.render(React.createElement(I18nProvider, null,
    React.createElement(Renderer.SimpleMarkdownRenderer, { content, enableFileReferences: false, emojiShortcodes }))));
  expect(host.querySelector('p')?.textContent).toBe('Shipped 🎉 🚀 at 12:30:45 :not_an_emoji:');
  expect(host.querySelector('code')?.textContent).toBe(':tada:');
});

test('handles empty, shrink and same-length replacement without stale text', async () => {
  await render('first');
  await render('other');
  expect(host.textContent).toBe('other');
  await render('x');
  expect(host.textContent).toBe('x');
  await render('');
  expect(host.textContent).toBe('');
});

test('preserves prose ranges while chat streams and after settlement', async () => {
  for (const isStreaming of [true, false]) {
    await act(() => root.render(React.createElement(I18nProvider, null,
      React.createElement(Renderer.MarkdownRenderer, {
        content: 'ETA 5~20s and 8~10 minutes. ~literal~ ~~Removed~~', isStreaming,
        messageId: 'tilde-stream', isAnimated: false, enableFileReferences: false,
      }))));
    expect(host.textContent).toContain('ETA 5~20s and 8~10 minutes.');
    expect(Array.from(host.querySelectorAll('del')).map(node => node.textContent)).toEqual(['Removed']);
  }
});

test('chooses static history and preserves the live block tree through settlement', async () => {
  const source = 'Stable prefix.\n\n```text\none\ntwo';
  const draw = async (content: string, isStreaming: boolean, messageId = 'message') => {
    await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownRenderer, { content, isStreaming, messageId, isAnimated: false, enableFileReferences: false }))));
  };
  await draw('Finished history.\n\n![remote](https://example.com/history.png)', false, 'history');
  expect(host.querySelector('[data-oc-markdown-block]')).toBeNull();
  expect(host.querySelector('img')).toBeNull();
  expect(host.querySelector('[data-oc-media-label]')?.textContent).toBe('history.png');
  await draw(source, true);
  const prefix = host.querySelector('p');
  const block = host.querySelector('[data-oc-markdown-block]');
  expect(block).not.toBeNull();
  expect(host.querySelector('[data-streamdown="code-block"] button')).not.toBeNull();
  await draw(source + '\n```', false);
  expect(host.querySelector('p') === prefix).toBe(true);
  expect(host.querySelector('[data-oc-markdown-block]')).toBe(block);
  expect(host.querySelector('[data-oc-code-source]')?.getAttribute('data-oc-code-source')).toBe('one\ntwo');
  await draw('Other history.', false, 'other');
  expect(host.querySelector('[data-oc-markdown-block]')).toBeNull();
});

test('native copy uses the selected Markdown and current plain-text setting', async () => {
  await render('**chosen** and unselected');
  const strong = host.querySelector('strong');
  if (!strong) throw new Error('Expected strong text');
  const selection = document.getSelection();
  const range = document.createRange(); range.selectNode(strong);
  selection?.removeAllRanges(); selection?.addRange(range);
  const copied = new Map<string, string>();
  const copy = () => {
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, value: string) => copied.set(type, value) } });
    strong.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  };
  copy();
  expect(copied.get('text/plain')).toBe('**chosen**');
  expect(copied.get('text/html')).toContain('<strong>chosen</strong>');
  // The composer reads this marker to paste OpenChamber's own copy as the Markdown source; an inline selection gets a span so it stays inline elsewhere.
  expect(copied.get('text/html')).toBe('<span data-openchamber-copy=""><strong>chosen</strong></span>');
  state.copyMessagesAsPlainText = true;
  copy();
  expect(copied.get('text/plain')).toBe('chosen');
  state.copyMessagesAsPlainText = false;
  selection?.removeAllRanges();
});

test('ordinary code copy and desktop menu use raw selected source under both prose settings', async () => {
  await render('```text\nalpha\nbeta\n\n```');
  const code = host.querySelector('pre code');
  if (!code) throw new Error('Missing native code');
  const range = document.createRange(); range.selectNodeContents(code);
  document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range);
  const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  try {
    for (const plain of [false, true]) {
      state.copyMessagesAsPlainText = plain;
      const copied = new Map<string, string>();
      const event = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, text: string) => copied.set(type, text) } });
      code.dispatchEvent(event);
      expect(copied.get('text/plain')).toBe('alpha\nbeta\n');
      expect(copied.has('text/html')).toBe(false);
      const menu = new Event('openchamber:copy', { cancelable: true });
      window.dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(true);
      expect(write.mock.calls.at(-1)).toEqual(['alpha\nbeta\n']);
    }
  } finally { write.mockRestore(); state.copyMessagesAsPlainText = false; document.getSelection()?.removeAllRanges(); }
});

test('mixed rich copy clips code at both ends and preserves full middle source', async () => {
  await render(['alpha', 'middle', 'omega'].map((code) => `\`\`\`text\n${code}\n\n\n\`\`\``).join('\n\n'));
  const owners = host.querySelectorAll('[data-oc-code-source]');
  const first = owners[0]?.querySelector('code span span')?.firstChild;
  const last = owners[2]?.querySelector('code span span')?.firstChild;
  if (!first || !last) throw new Error('Missing native code text');
  const range = document.createRange();
  range.setStart(first, 2);
  range.setEnd(last, 3);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  const copied = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, value: string) => copied.set(type, value) } });
  try {
    first.parentElement?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(copied.get('text/plain')).toBe('```\npha\n\n```\n\n```\nmiddle\n\n```\n\n```\nome\n```');
    const recipient = document.createElement('template');
    recipient.innerHTML = copied.get('text/html') ?? '';
    expect(Array.from(recipient.content.querySelectorAll('pre code'), (code) => code.textContent)).toEqual(['pha\n\n', 'middle\n\n', 'ome']);
    expect(Array.from(owners, (owner) => owner.getAttribute('data-oc-code-source'))).toEqual(['alpha\n\n', 'middle\n\n', 'omega\n\n']);
  } finally {
    selection?.removeAllRanges();
  }
});

test('desktop prose menu follows the copy setting and prevents the menu fallback', async () => {
  await render('**menu**');
  const strong = host.querySelector('strong');
  if (!strong) throw new Error('Missing prose');
  const range = document.createRange(); range.selectNode(strong);
  document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range);
  const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  try {
    for (const plain of [false, true]) {
      state.copyMessagesAsPlainText = plain;
      const menu = new Event('openchamber:copy', { cancelable: true });
      window.dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(true);
      expect(write.mock.calls.at(-1)).toEqual([plain ? 'menu' : '**menu**']);
    }
  } finally { write.mockRestore(); state.copyMessagesAsPlainText = false; document.getSelection()?.removeAllRanges(); }
});

// Writes of the async clipboard: the desktop menu, the message Copy button and the selection export all end in copyMarkdownToClipboard.
const richClipboardWrites = async <T>(run: () => Promise<T>): Promise<Record<string, string>[]> => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');
  class FakeClipboardItem { constructor(readonly items: Record<string, Blob>) {} static supports = () => false; }
  Object.defineProperty(globalThis, 'ClipboardItem', { value: FakeClipboardItem, configurable: true, writable: true });
  const written: Record<string, Blob>[] = [];
  const write = spyOn(navigator.clipboard, 'write').mockImplementation(async (items) => {
    for (const item of items) if (item instanceof FakeClipboardItem) written.push(item.items);
  });
  try {
    await run();
    return await Promise.all(written.map(async (items) => Object.fromEntries(await Promise.all(Object.entries(items).map(async ([type, blob]) => [type, await blob.text()] as const)))));
  } finally {
    write.mockRestore();
    if (original) Object.defineProperty(globalThis, 'ClipboardItem', original);
    else Reflect.deleteProperty(globalThis, 'ClipboardItem');
  }
};

test('desktop menu copy marks rich HTML: a span for an inline selection, a div for blocks', async () => {
  await render('**menu** copy\n\n- one\n- two');
  const strong = host.querySelector('strong');
  const list = host.querySelector('ul');
  if (!strong || !list) throw new Error('Missing prose');
  const select = (node: Element) => {
    const range = document.createRange(); range.selectNode(node);
    document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range);
  };
  try {
    select(strong);
    const [inline] = await richClipboardWrites(async () => { window.dispatchEvent(new Event('openchamber:copy', { cancelable: true })); await Promise.resolve(); });
    expect(inline?.['text/html']).toBe('<span data-openchamber-copy=""><strong>menu</strong></span>');
    select(list);
    const [block] = await richClipboardWrites(async () => { window.dispatchEvent(new Event('openchamber:copy', { cancelable: true })); await Promise.resolve(); });
    expect(block?.['text/html']?.startsWith('<div data-openchamber-copy="">')).toBe(true);
    expect(block?.['text/html']).toContain('>one</li>');
  } finally { document.getSelection()?.removeAllRanges(); }
});

test('the message Copy button and the selection export mark their HTML, and the plain text stays unmarked', async () => {
  const { copyAssistantText } = await import('./message/copyAssistantText');
  const { copySelectionMarkdown } = await import('./messageSelection/selectionExport');
  const [button] = await richClipboardWrites(() => copyAssistantText('Some **bold** text'));
  expect(button?.['text/html']?.startsWith('<div data-openchamber-copy="">')).toBe(true);
  expect(button?.['text/html']).toContain('<strong>bold</strong>');
  expect(button?.['text/plain']).toBe('Some **bold** text');
  const [selection] = await richClipboardWrites(() => copySelectionMarkdown([
    { kind: 'answer', key: 'm1', messageId: 'm1', segments: ['An *answer*'], providerID: null, modelID: null },
  ]));
  expect(selection?.['text/html']?.startsWith('<div data-openchamber-copy="">')).toBe(true);
  expect(selection?.['text/html']).toContain('<em>answer</em>');
});

test('wrap settings update the actual Markdown root without replacing content', async () => {
  await render('same source');
  const paragraph = host.querySelector('p');
  const markdown = host.querySelector('[data-markdown-content]');
  expect(markdown?.hasAttribute('dir')).toBe(false);
  expect(markdown?.getAttribute('data-code-wrap')).toBe('false');
  state.codeBlockLineWrap = true;
  state.tableCellWrap = false;
  await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, { content: 'same source', enableFileReferences: false }))));
  expect(host.querySelector('[data-markdown-content]')?.getAttribute('data-code-wrap')).toBe('true');
  expect(host.querySelector('[data-markdown-content]')?.getAttribute('data-table-wrap')).toBe('false');
  // The wrappers differ in this fixture; subsequent same-source changes retain identity.
  const stable = host.querySelector('p');
  state.codeBlockLineWrap = false;
  await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, { content: 'same source', enableFileReferences: false }))));
  expect(host.querySelector('p') === stable).toBe(true);
  expect(paragraph?.textContent).toBe('same source');
  state.tableCellWrap = true;
});

test('wrap toggle buttons show their pressed fill while active (#6042)', async () => {
  const source = '```js\nconst x = 1;\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |';
  const rerender = () => act(async () => {
    root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, { content: source, enableFileReferences: false })));
  });
  await render(source);

  state.codeBlockLineWrap = true;
  state.tableCellWrap = true;
  await rerender();
  const codeWrap = host.querySelector('[data-streamdown="code-block-actions"] button[aria-pressed="true"]');
  expect(codeWrap).not.toBeNull();
  // The pressed fill is what tells the user the toggle is on; aria-pressed
  // alone was invisible on the ghost variant (#6042).
  expect(codeWrap?.className).toContain('bg-interactive-selection');
  const tableWrap = host.querySelector('[data-streamdown="table-controls"] button[aria-pressed="true"]');
  expect(tableWrap).not.toBeNull();
  expect(tableWrap?.className).toContain('bg-interactive-selection');

  state.codeBlockLineWrap = false;
  state.tableCellWrap = false;
  await rerender();
  const restingCodeWrap = host.querySelector('[data-streamdown="code-block-actions"] button[aria-pressed="false"]');
  expect(restingCodeWrap?.className).not.toContain('bg-interactive-selection');
  const restingTableWrap = host.querySelector('[data-streamdown="table-controls"] button[aria-pressed="false"]');
  expect(restingTableWrap?.className).not.toContain('bg-interactive-selection');
});

test('same-source theme repaint keeps nodes and publishes syntax variables on the consumer root', async () => {
  await render('theme text');
  const paragraph = host.querySelector('p');
  const oldColor = host.querySelector<HTMLElement>('[data-markdown-content]')?.style.getPropertyValue('--md-syntax-keyword');
  currentTheme = getDefaultTheme(true);
  // A parent theme context update redraws the shared renderer with the same source.
  await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.SimpleMarkdownRenderer, { content: 'theme text', enableFileReferences: false, className: 'theme-fixture' }))));
  const markdown = host.querySelector<HTMLElement>('[data-markdown-content]');
  expect(host.querySelector('p') === paragraph).toBe(true);
  expect(markdown?.style.getPropertyValue('--md-syntax-keyword')).toBe(currentTheme.colors.syntax.base.keyword);
  expect(markdown?.style.getPropertyValue('--md-syntax-keyword')).not.toBe(oldColor);
  currentTheme = getDefaultTheme(false);
});

test('exports the shared Markdown renderer with bounded real highlighting and no media requests or controls', async () => {
  const { renderMarkdownForExport } = await import('./markdown/renderMarkdownForExport');
  const source = '**bold**\n\n```typescript\nconst value = 1;\n\n\n```\n\n```javascript\nconst value = 1;\n\n\n```\n\n![remote](https://example.com/pixel.png)';
  const fallbackSource = 'plain fallback\n'.repeat(1201).trimEnd();
  const imageSource = `${source}\n\n\`\`\`text\n\`\`\`\n\n\`\`\`typescript\n${fallbackSource}\n\`\`\``;
  const before = document.body.childElementCount;
  let copied: HTMLElement | undefined;
  await act(async () => { copied = await renderMarkdownForExport(source, { purpose: 'copy' }); });
  expect(copied?.querySelector('strong')?.textContent).toBe('bold');
  expect(copied?.querySelector('button,video,source') === null).toBe(true);
  expect(copied?.querySelector('pre code')?.textContent).toBe('const value = 1;\n\n');
  expect(document.body.childElementCount).toBe(before);
  let image: HTMLElement | undefined;
  // The export helper synchronously commits its own temporary root.
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: false });
  try { image = await renderMarkdownForExport(imageSource, { purpose: 'image' }); }
  finally { Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true }); }
  expect(image?.querySelector('code span[style*="color"]')).not.toBeNull();
  const cards = Array.from(image?.querySelectorAll('[data-streamdown="code-block"]') ?? []);
  expect(cards).toHaveLength(4);
  expect(cards.slice(0, 2).every((card) => card.querySelector('code span[style*="color"]'))).toBe(true);
  expect(Array.from(cards[0].querySelectorAll('code > span'), (row) => row.textContent?.replace(/^\n$/, '')).join('\n')).toBe('const value = 1;\n\n');
  expect(cards[2].querySelector('code')?.textContent?.trim()).toBe('');
  const fallbackRows = Array.from(cards[3].querySelectorAll('code > span'), (row) => row.textContent);
  expect(fallbackRows.join('\n')).toBe(fallbackSource);
  expect(image?.querySelector('button,img,video,source')).toBeNull();
  expect(document.body.childElementCount).toBe(before);
}, 15000);

test('copy and image exports never publish signed media sources or no-title video URLs', async () => {
  const { renderMarkdownForExport } = await import('./markdown/renderMarkdownForExport');
  const source = ['![image](https://host.test/pic.png?oc_url_token=URL_SECRET)', '![video](https://host.test/demo.mp4?oc_client_token=CLIENT_SECRET)', 'https://host.test/clip.mp4?oc_url_token=NO_TITLE_SECRET'].join('\n\n');
  for (const purpose of ['copy', 'image'] as const) {
    let output: HTMLElement | undefined;
    await act(async () => { output = await renderMarkdownForExport(source, { purpose }); });
    expect(output?.innerHTML).not.toContain('SECRET');
    expect(output?.innerHTML).not.toContain('oc_url_token');
    expect(output?.innerHTML).not.toContain('oc_client_token');
    expect(output?.querySelector('img,video,source')).toBeNull();
    expect(output?.textContent).toContain('clip.mp4');
  }
});

test('native rich selection normalization keeps safe original media and ordinary URL query parameters', async () => {
  await render('**rich** ![signed](https://host.test/image.png?oc_client_token=NATIVE_SECRET) [ordinary](https://example.test/page?tracking=keep)', false, false);
  const paragraph = host.querySelector('p');
  if (!paragraph) throw new Error('Missing selected paragraph');
  const range = document.createRange(); range.selectNode(paragraph);
  document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range);
  for (const plain of [false, true]) {
    state.copyMessagesAsPlainText = plain;
    const copied = new Map<string, string>();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, text: string) => copied.set(type, text) } });
    paragraph.dispatchEvent(event);
    expect(copied.get('text/html')).toContain('<strong>rich</strong>');
    expect(copied.get('text/html')).not.toContain('NATIVE_SECRET');
    expect(copied.get('text/html')).toContain('tracking=keep');
    expect(copied.get('text/plain')).not.toContain('NATIVE_SECRET');
  }
  state.copyMessagesAsPlainText = false;
  document.getSelection()?.removeAllRanges();
});

test('rich prose-to-partial-code selection cannot expand to the unselected code tail', async () => {
  await render('Selected **prose**.\n\n```text\nfirst\nUNSELECTED_TAIL\n```');
  const paragraph = host.querySelector('p');
  const firstLine = host.querySelector('pre code > span');
  if (!paragraph || !firstLine) throw new Error('Missing partial selection nodes');
  const liveHtml = host.innerHTML;
  const range = document.createRange(); range.setStart(paragraph, 0); range.setEnd(firstLine, firstLine.childNodes.length);
  document.getSelection()?.removeAllRanges(); document.getSelection()?.addRange(range);
  const copied = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, text: string) => copied.set(type, text) } });
  paragraph.dispatchEvent(event);
  expect(copied.get('text/plain')).toContain('first');
  expect(copied.get('text/plain')).not.toContain('UNSELECTED_TAIL');
  expect(copied.get('text/html')).toContain('first');
  expect(copied.get('text/html')).not.toContain('UNSELECTED_TAIL');
  expect(host.innerHTML).toBe(liveHtml);
  document.getSelection()?.removeAllRanges();
});

test('shared raw-document export components use name-only fallback for signed videos without titles', async () => {
  for (const purpose of ['copy', 'image'] as const) {
    await act(() => root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.MarkdownContent, {
      content: '<video src="https://host.test/clip.mp4?oc_url_token=RAW_SECRET&oc_client_token=OTHER_SECRET"></video>',
      allowRawHtml: true, purpose, enableFileReferences: false,
    }))));
    expect(host.textContent).toBe('clip.mp4');
    expect(host.innerHTML).not.toContain('SECRET');
    expect(host.querySelector('[data-oc-media-source]')).toBeNull();
    expect(host.querySelector('video')).toBeNull();
  }
});

const MERMAID_DOC = '```mermaid\ngraph TD\n  A[Start] --> B[Finish]\n```';
const portalMermaidBlocks = () => Array.from(document.body.querySelectorAll('[data-streamdown="mermaid-block"]'))
  .filter((el) => !host.contains(el));
const clickInlineDiagram = async () => {
  const block = host.querySelector('[data-streamdown="mermaid-block"]');
  expect(block).not.toBeNull();
  await act(async () => block?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await act(async () => { await import('./message/ToolOutputDialog'); });
};

test('a mermaid click reaches a caller-provided onShowPopup and never mounts the hosted viewer', async () => {
  const popups: ToolPopupContent[] = [];
  await act(async () => {
    root.render(React.createElement(I18nProvider, null, React.createElement(Renderer.SimpleMarkdownRenderer, {
      content: MERMAID_DOC,
      enableFileReferences: false,
      hostsDiagramPreview: true,
      onShowPopup: (content: ToolPopupContent) => { popups.push(content); },
    })));
  });
  await clickInlineDiagram();
  expect(popups).toHaveLength(1);
  expect(popups[0]?.mermaid?.source).toContain('graph TD');
  expect(portalMermaidBlocks()).toHaveLength(0);
  expect(state.isImagePreviewOpen).toBe(false);
  await act(() => root.render(null));
});

test('a surface that does not host the viewer leaves a diagram click inert', async () => {
  await render(MERMAID_DOC);
  await clickInlineDiagram();
  expect(portalMermaidBlocks()).toHaveLength(0);
  expect(state.isImagePreviewOpen).toBe(false);
  await act(() => root.render(null));
});

test('a hosting surface opens the viewer above a mobile sheet; Escape and Back close the viewer alone', async () => {
  const backLayers = await import('@/lib/mobileBackLayers');
  let sheetClosed = 0;
  const unregisterSheet = backLayers.registerBackLayer(() => { sheetClosed += 1; });
  try {
    await render(MERMAID_DOC, false, false, true);
    await clickInlineDiagram();
    const viewer = portalMermaidBlocks();
    expect(viewer).toHaveLength(1);
    expect(viewer[0]?.querySelector('svg')).not.toBeNull();
    expect(viewer[0]?.closest('.fixed.inset-0')?.classList.contains('z-[70]')).toBe(true);
    expect(state.isImagePreviewOpen).toBe(true);

    // The diagram inside the viewer must not open a second viewer.
    await act(async () => viewer[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(portalMermaidBlocks()).toHaveLength(1);

    // Escape is consumed by the viewer: a document-level listener, where Base UI
    // dialogs and the mobile sheet listen, must never see the key.
    let documentSawEscape = false;
    const probe = (event: KeyboardEvent) => { if (event.key === 'Escape') documentSawEscape = true; };
    document.addEventListener('keydown', probe);
    try {
      await act(async () => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
    } finally {
      document.removeEventListener('keydown', probe);
    }
    expect(documentSawEscape).toBe(false);
    expect(state.isImagePreviewOpen).toBe(false);
    expect(sheetClosed).toBe(0);

    // Reopened, the phone's Back closes the viewer first and leaves the sheet.
    await clickInlineDiagram();
    expect(state.isImagePreviewOpen).toBe(true);
    await act(async () => { expect(backLayers.closeTopmostBackLayer()).toBe(true); });
    expect(state.isImagePreviewOpen).toBe(false);
    expect(sheetClosed).toBe(0);
    await act(async () => { backLayers.closeTopmostBackLayer(); });
    expect(sheetClosed).toBe(1);
  } finally {
    unregisterSheet();
  }
  await act(() => root.render(null));
  expect(state.isImagePreviewOpen).toBe(false);
});

test('unmounting the renderer with the viewer open releases the global preview flag', async () => {
  await render(MERMAID_DOC, false, false, true);
  await clickInlineDiagram();
  expect(portalMermaidBlocks()).toHaveLength(1);
  expect(state.isImagePreviewOpen).toBe(true);
  // File and surface switches unmount the renderer without closing the viewer
  // first; the store flag must not outlive it, or global shortcuts stay dead.
  await act(() => root.render(null));
  expect(state.isImagePreviewOpen).toBe(false);
});
