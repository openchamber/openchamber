import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { plugin } from 'bun';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AgentConfig } from '@/stores/useAgentsStore';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement, HTMLTextAreaElement: browser.HTMLTextAreaElement,
  Event: browser.Event, FocusEvent: browser.FocusEvent, CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
  const url = String(input instanceof Request ? input.url : input);
  return Response.json(url.includes('/config/mcp') ? [] : { home: '/test' });
});

const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useAgentsStore } = await import('@/stores/useAgentsStore');
plugin({
  name: 'agent-settings-provider-logos',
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
const { AgentsPage } = await import('./AgentsPage');
const container = document.createElement('div');
document.body.appendChild(container);
let root: ReturnType<typeof createRoot>;
beforeEach(() => { root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); });
afterAll(() => { fetchSpy.mockRestore(); browser.close(); });

test('an agent catalog refresh during save preserves the newer blurred draft', async () => {
  let system = 'initial';
  const writes: Array<{ value: string; finish: () => void }> = [];
  const agent = { id: 'test', name: 'test', displayName: 'Test', mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'test', agentsByDirectory: { __default__: [agent] },
    getAgentByName: () => useAgentsStore.getState().agentsByDirectory.__default__?.[0] ?? null,
    fetchAgentEntity: async () => ({ source: 'json', scope: 'user', path: '/config.json', legacy: false, config: { system } }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/config.json' }),
    updateAgent: async (_name, config) => new Promise((resolve) => {
      writes.push({ value: config.system ?? '', finish: () => resolve({ ok: true }) });
    }),
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const field = [...container.querySelectorAll<HTMLTextAreaElement>('textarea')].find((entry) => entry.value === 'initial');
  if (!field) throw new Error('Missing agent system field');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Missing textarea setter');
  const edit = async (value: string) => {
    await act(async () => { setValue.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  };
  await edit('older');
  await edit('newer');
  expect(writes.map((write) => write.value)).toEqual(['older']);
  await act(async () => {
    system = 'older';
    useAgentsStore.setState({ agentsByDirectory: { __default__: [{ ...agent, system }] } });
  });
  expect(field.value).toBe('newer');
  await act(async () => { writes[0].finish(); });
  expect(writes.map((write) => write.value)).toEqual(['older', 'newer']);
  await act(async () => {
    useAgentsStore.setState({ agentsByDirectory: { __default__: [{ ...agent, system }] } });
  });
  expect(field.value).toBe('newer');
  await act(async () => {
    useAgentsStore.setState({ selectedAgentName: 'other', agentsByDirectory: { __default__: [{ ...agent, name: 'other' }] } });
  });
  expect(field.value).toBe('older');
  await act(async () => { writes[1].finish(); });
});

test('edits made before an agent loads are kept and saved to that agent', async () => {
  const agent = (name: string) => ({ id: name, name, displayName: name, mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] });
  const stored = new Map([
    ['reviewer', { description: 'Reviews code', system: 'Review prompt.', model: 'p/a#low' }],
    ['helper', { description: 'Original helper', system: 'Helper prompt.', model: 'p/b' }],
    ['writer', { description: 'Writes docs', system: 'Writer prompt.' }],
  ]);
  const pendingReads = new Map<string, () => void>();
  const writes: Array<Partial<AgentConfig> & { name: string }> = [];
  useAgentsStore.setState({
    selectedAgentName: 'reviewer', agentsByDirectory: { __default__: [...stored.keys()].map(agent) },
    getAgentByName: (name) => useAgentsStore.getState().agentsByDirectory.__default__?.find((entry) => entry.name === name),
    fetchAgentEntity: async (name) => {
      if (name !== 'reviewer') await new Promise<void>((resolve) => { pendingReads.set(name, resolve); });
      return { source: 'md', scope: 'project', path: `/${name}.md`, legacy: false, config: stored.get(name) ?? {} };
    },
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'md', path: '/agent.md' }),
    updateAgent: async (name, config) => {
      writes.push({ name, description: config.description, system: config.system, model: config.model, permissions: config.permissions });
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const fields = [...container.querySelectorAll<HTMLTextAreaElement>('textarea')];
  const description = fields.find((entry) => entry.value === 'Reviews code');
  const system = fields.find((entry) => entry.value === 'Review prompt.');
  const variant = [...container.querySelectorAll<HTMLInputElement>('input')].find((entry) => entry.value === 'low');
  if (!description || !system || !variant) throw new Error('Missing agent text fields');
  const type = async (field: HTMLTextAreaElement | HTMLInputElement, value: string) => {
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
    await act(async () => { setValue?.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const blur = async (field: HTMLTextAreaElement | HTMLInputElement) => {
    await act(async () => { field.blur(); field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  };

  await act(async () => { useAgentsStore.setState({ selectedAgentName: 'helper' }); });
  await type(description, 'Updated helper');
  await blur(description);
  await type(variant, 'high');
  await blur(variant);
  expect(writes).toEqual([]);
  const ask = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Default permission for all tools"] button')]
    .find((button) => button.textContent === 'Ask');
  if (!ask) throw new Error('Missing default permission choice');
  await act(async () => { ask.click(); });
  const permissionWrite = { name: 'helper', permissions: [{ action: '*', resource: '*', effect: 'ask' }] };
  expect(writes).toEqual([permissionWrite]);
  await act(async () => { pendingReads.get('helper')?.(); });
  expect([description.value, system.value]).toEqual(['Updated helper', 'Helper prompt.']);
  expect(writes).toEqual([permissionWrite, { name: 'helper', description: 'Updated helper', system: 'Helper prompt.', model: 'p/b#high' }]);

  await act(async () => { useAgentsStore.setState({ selectedAgentName: 'writer' }); });
  system.focus();
  await type(system, 'Write tests ');
  await act(async () => { pendingReads.get('writer')?.(); });
  expect([description.value, system.value]).toEqual(['Writes docs', 'Write tests ']);
  expect(writes).toHaveLength(2);
  await blur(system);
  expect(writes[2]).toEqual({ name: 'writer', description: 'Writes docs', system: 'Write tests', model: null });
});
