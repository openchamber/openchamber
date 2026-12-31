import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement, HTMLTextAreaElement: browser.HTMLTextAreaElement,
  HTMLButtonElement: browser.HTMLButtonElement, NodeFilter: browser.NodeFilter,
  Event: browser.Event, FocusEvent: browser.FocusEvent, CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ home: '/test' }));
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useMcpConfigStore } = await import('@/stores/useMcpConfigStore');
const { useMcpStore } = await import('@/stores/useMcpStore');
const { McpPage } = await import('./McpPage');
const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
afterAll(async () => { await act(async () => root.unmount()); fetchSpy.mockRestore(); browser.close(); });

test('an MCP catalog echo preserves a newer draft before and after save completion', async () => {
  const writes: Array<{ value: string; finish: () => void }> = [];
  const server = { name: 'test', type: 'remote' as const, url: 'https://initial.test' };
  useMcpStore.setState({ refresh: async () => {} });
  useMcpConfigStore.setState({
    selectedMcpName: 'test', serversByDirectory: { __default__: [server] },
    getMcpByName: () => useMcpConfigStore.getState().serversByDirectory.__default__?.[0] ?? null,
    updateMcp: async (_name, config) => new Promise((resolve) => {
      writes.push({ value: config.url ?? '', finish: () => resolve({ ok: true }) });
    }),
  });
  await act(async () => { root.render(<I18nProvider><McpPage /></I18nProvider>); });
  const field = [...container.querySelectorAll<HTMLInputElement>('input')].find((entry) => entry.value === server.url);
  if (!field) throw new Error('Missing MCP URL field');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Missing input setter');
  const edit = async (value: string, blur = true) => {
    await act(async () => { setValue.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); });
    if (blur) await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  };
  await edit('https://older.test ');
  await edit('https://newer.test', false);
  expect(writes.map((write) => write.value)).toEqual(['https://older.test ']);
  const echo = () => useMcpConfigStore.setState({ serversByDirectory: { __default__: [{ ...server, url: 'https://older.test' }] } });
  await act(async () => { echo(); });
  expect(field.value).toBe('https://newer.test');
  await act(async () => { writes[0].finish(); });
  await act(async () => { echo(); });
  expect(field.value).toBe('https://newer.test');
  await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  expect(writes.map((write) => write.value)).toEqual(['https://older.test ', 'https://newer.test']);
  await act(async () => { echo(); });
  expect(field.value).toBe('https://newer.test');
  await act(async () => {
    useMcpConfigStore.setState({ selectedMcpName: 'other', serversByDirectory: { __default__: [{ ...server, name: 'other', url: 'https://older.test ' }] } });
  });
  expect(field.value).toBe('https://older.test ');
  await act(async () => { writes[1].finish(); });
});

test('removing a variable keeps the reveal state on the rows below it', async () => {
  await act(async () => {
    useMcpConfigStore.setState({
      selectedMcpName: 'env',
      serversByDirectory: { __default__: [{ name: 'env', type: 'local', command: ['npx'], environment: { A: 'one', B: 'two', C: 'three' } }] },
      updateMcp: async () => ({ ok: true }),
    });
  });
  const typeOf = (value: string) => [...container.querySelectorAll<HTMLInputElement>('input')].find((entry) => entry.value === value)?.type;
  await act(async () => { container.querySelectorAll<HTMLElement>('button[title="Show"]')[1]?.click(); });
  expect([typeOf('two'), typeOf('three')]).toEqual(['text', 'password']);
  await act(async () => { container.querySelector<HTMLElement>('button[aria-label="Remove variable"]')?.click(); });
  expect(typeOf('one')).toBe(undefined);
  expect([typeOf('two'), typeOf('three')]).toEqual(['text', 'password']);
});

test('a link typed into the command box continues in the link field', async () => {
  await act(async () => {
    useMcpConfigStore.setState({ selectedMcpName: 'local', serversByDirectory: { __default__: [{ name: 'local', type: 'local', command: ['npx'] }] } });
  });
  const box = [...container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((entry) => entry.value === 'npx');
  if (!box) throw new Error('Missing MCP command field');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Missing textarea setter');
  await act(async () => {
    box.focus();
    setValue.call(box, 'https://m');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const link = [...container.querySelectorAll<HTMLInputElement>('input')].find((entry) => entry.value === 'https://m');
  if (!link) throw new Error('Missing MCP URL field');
  expect(document.activeElement === link).toBe(true);
  expect(link.selectionStart).toBe('https://m'.length);
});

test('importing a JSON snippet keeps its OAuth client settings', async () => {
  const { MCP_DRAFT_OAUTH_UNSET } = await import('./mcpDraft');
  const created: import('@/stores/useMcpConfigStore').McpDraft[] = [];
  await act(async () => {
    useMcpConfigStore.setState({
      selectedMcpName: 'new-mcp-server',
      serversByDirectory: { __default__: [] },
      mcpDraft: {
        name: 'new-mcp-server', scope: 'user', type: 'local', command: [], url: '', environment: [], headers: [],
        ...MCP_DRAFT_OAUTH_UNSET, oauthAuthServerMetadataUrl: '', protocol: 'auto',
        timeoutStartup: '', timeoutCatalog: '', timeoutExecution: '', codemode: 'default', disabled: false,
      },
      createMcp: async (config) => { created.push(config); return { ok: true }; },
    });
  });
  const click = async (scope: string, label: string) => {
    const button = [...document.querySelectorAll<HTMLElement>(`${scope} button`)].find((entry) => entry.textContent?.trim() === label);
    if (!button) throw new Error(`Missing button: ${label}`);
    await act(async () => { button.click(); });
  };
  await click('body', 'Import from JSON snippet');
  const box = document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea');
  if (!box) throw new Error('Missing import field');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Missing textarea setter');
  await act(async () => {
    setValue.call(box, JSON.stringify({
      mcp: { docs: { type: 'remote', url: 'https://docs.test/mcp', oauth: { client_id: 'abc', client_secret: 'shh', callback_port: 4242 } } },
    }));
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click('[role="dialog"]', 'Import');
  await click('body', 'Create');
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({
    name: 'docs', oauthEnabled: true, oauthClientId: 'abc', oauthClientSecret: 'shh', oauthCallbackPort: '4242',
  });
});
