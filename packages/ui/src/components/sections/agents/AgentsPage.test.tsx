import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { plugin } from 'bun';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

const { act, StrictMode } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useAgentsStore } = await import('@/stores/useAgentsStore');
type PermissionRule = import('@/stores/useAgentsStore').PermissionRule;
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
type TestStoredAgent = { mode?: 'primary' | 'subagent' | 'all'; description?: string; permissions?: PermissionRule[] };
const emptyRequest = { settings: {}, headers: {}, body: {} };
const modeButton = (label: string) => [...container.querySelectorAll('button')]
  .find((button) => button.textContent === label && button.hasAttribute('aria-pressed') && button.closest('fieldset'));
const click = async (button: HTMLButtonElement | undefined) => {
  if (!button) throw new Error('Missing button');
  await act(async () => { button.click(); });
};
const blurDescription = async () => {
  await act(async () => {
    container.querySelector('textarea[rows="2"]')?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
};
const renderPage = async () => {
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
};

const builtInAgentOnDisk = (initial: TestStoredAgent | null = null) => {
  const disk = { stored: initial, refreshFails: false, hold: null as Promise<void> | null };
  const writes: Array<{ mode?: string | null; removeIfEmpty?: boolean }> = [];
  const build = { id: 'build', name: 'build', displayName: 'build', request: emptyRequest, hidden: false, permissions: [] };
  const other = { ...build, id: 'other', name: 'other', displayName: 'other', mode: 'subagent' as const };
  const revision = () => (disk.stored ? JSON.stringify(disk.stored) : 'none');
  const refresh = () => useAgentsStore.setState({
    agentsByDirectory: { __default__: [{ ...build, mode: disk.stored?.mode ?? 'primary' }, other] },
  });
  useAgentsStore.setState({
    selectedAgentName: 'build', agentDraft: null,
    getAgentByName: (name: string) => useAgentsStore.getState().agentsByDirectory.__default__?.find((entry) => entry.name === name),
    fetchAgentEntity: async (name: string) => (name === 'other'
      ? { source: 'json', scope: 'user', path: '/other.md', legacy: false, config: { mode: 'subagent' }, revision: 'other' }
      : { source: disk.stored ? 'md' : 'none', scope: disk.stored ? 'user' : null, path: null, legacy: false,
        config: { ...disk.stored }, revision: revision(), builtInMode: 'primary' }),
    fetchAgentPermissions: async () => ({ global: [], agent: disk.stored?.permissions ?? [], effective: [], source: 'md', path: null, revision: revision() }),
    updateAgent: async (_name, config, _directory, guard) => {
      writes.push({ mode: config.mode, removeIfEmpty: guard?.removeIfEmpty });
      await disk.hold;
      const next: TestStoredAgent = { ...disk.stored };
      if (config.mode === null) delete next.mode;
      else if (config.mode) next.mode = config.mode;
      if (config.description === null) delete next.description;
      else if (config.description) next.description = config.description;
      if (config.permissions?.length) next.permissions = config.permissions;
      else if (config.permissions) delete next.permissions;
      const matched = guard?.overrideRevision === revision();
      const empty = Object.keys(next).length === 0;
      if (empty && guard?.removeIfEmpty && !matched) return { ok: false, conflict: true };
      disk.stored = empty && guard?.removeIfEmpty ? null : next;
      if (!disk.refreshFails) refresh();
      return { ok: !disk.refreshFails, written: true, revision: matched ? revision() : null };
    },
  });
  refresh();
  return { disk, writes, refresh };
};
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

test('a newly selected agent cannot be edited until its config is read, so an early edit is never overwritten', async () => {
  const pending = new Map<string, (description: string) => void>();
  const writes: Array<{ name: string; description?: string | null; mode?: string | null }> = [];
  const agent = (name: string) => ({ id: name, name, displayName: name, mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] });
  useAgentsStore.setState({
    selectedAgentName: 'first', agentsByDirectory: { __default__: [agent('first'), agent('second')] },
    getAgentByName: (name: string) => useAgentsStore.getState().agentsByDirectory.__default__?.find((entry) => entry.name === name),
    fetchAgentEntity: async (name: string) => new Promise((resolve) => {
      pending.set(name, (description) => resolve({ source: 'json', scope: 'user', path: `/${name}.md`, legacy: false, config: { description } }));
    }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/config.json' }),
    updateAgent: async (name, config) => {
      writes.push({ name, description: config.description, mode: config.mode });
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const descriptionField = () => container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]');
  const editable = () => descriptionField()?.closest('fieldset')?.disabled === false;
  await act(async () => { pending.get('first')?.('First agent'); });
  expect(descriptionField()?.value).toBe('First agent');
  expect(editable()).toBe(true);

  await act(async () => { useAgentsStore.setState({ selectedAgentName: 'second' }); });
  expect(editable()).toBe(false);

  await act(async () => { pending.get('second')?.('Second agent'); });
  const field = descriptionField();
  expect(editable()).toBe(true);
  expect(field?.value).toBe('Second agent');

  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  if (!field || !setValue) throw new Error('Missing description field');
  await act(async () => { setValue.call(field, 'Edited second'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  expect(writes).toEqual([{ name: 'second', description: 'Edited second', mode: null }]);
});

test('switching a built-in agent mode away and back removes the override', async () => {
  const { disk, writes } = builtInAgentOnDisk();
  await renderPage();
  expect(modeButton('Primary')?.getAttribute('aria-pressed')).toBe('true');
  await click(modeButton('Subagent'));
  expect(disk.stored).toEqual({ mode: 'subagent' });
  await click(modeButton('Primary'));
  expect(writes.map((write) => write.mode)).toEqual(['subagent', null]);
  expect(disk.stored).toBeNull();
});

test('an override already on disk is removed when its mode goes back to the built-in one', async () => {
  const { disk } = builtInAgentOnDisk({ mode: 'subagent' });
  await renderPage();
  expect(modeButton('Subagent')?.getAttribute('aria-pressed')).toBe('true');
  await click(modeButton('Primary'));
  expect(disk.stored).toBeNull();
});

test('a mode saved before the catalog refresh failed can still be switched back', async () => {
  const { disk, writes } = builtInAgentOnDisk();
  await renderPage();
  disk.refreshFails = true;
  await click(modeButton('Subagent'));
  expect(disk.stored).toEqual({ mode: 'subagent' });
  await blurDescription();
  expect(writes).toHaveLength(1);
  await click(modeButton('Primary'));
  expect(disk.stored).toBeNull();
  await blurDescription();
  expect(writes).toHaveLength(2);
});

test('blurring an untouched form after the agent changed on disk writes nothing', async () => {
  const { disk, writes, refresh } = builtInAgentOnDisk();
  await renderPage();
  await click(modeButton('Subagent'));
  await act(async () => { disk.stored = { mode: 'all', description: 'Edited elsewhere' }; refresh(); });
  expect(modeButton('All')?.getAttribute('aria-pressed')).toBe('true');
  await blurDescription();
  expect(writes).toHaveLength(1);
  expect(disk.stored).toEqual({ mode: 'all', description: 'Edited elsewhere' });
});

test('an override replaced on disk is kept and shown instead of being removed', async () => {
  const { disk } = builtInAgentOnDisk({ mode: 'subagent' });
  await renderPage();
  disk.stored = { description: 'Replaced' };
  await click(modeButton('Primary'));
  expect(disk.stored).toEqual({ description: 'Replaced' });
  expect(container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]')?.value).toBe('Replaced');
});

test('clearing the last permission rule removes the override', async () => {
  const { disk } = builtInAgentOnDisk({ permissions: [{ action: '*', resource: '*', effect: 'deny' }] });
  await renderPage();
  const unset = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Default' && button.closest('fieldset') === null);
  await click(unset);
  expect(disk.stored).toBeNull();
});

test('a built-in agent waits for its resolved mode before it can be edited', async () => {
  const writes: Array<{ mode?: string | null; description?: string | null }> = [];
  const build = { id: 'build', name: 'build', displayName: 'build', mode: 'primary' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'build', agentDraft: null, agentsByDirectory: { __default__: [] },
    getAgentByName: () => useAgentsStore.getState().agentsByDirectory.__default__?.[0] ?? null,
    fetchAgentEntity: async () => ({ source: 'none', scope: null, path: null, legacy: false, config: {} }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'none', path: null }),
    updateAgent: async (_name, config) => {
      writes.push({ mode: config.mode, description: config.description });
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const description = () => container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]');
  expect(description()?.closest('fieldset')?.disabled).toBe(true);

  await act(async () => { useAgentsStore.setState({ agentsByDirectory: { __default__: [build] } }); });
  expect(description()?.closest('fieldset')?.disabled).toBe(false);
  expect(modeButton('Primary')?.getAttribute('aria-pressed')).toBe('true');

  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  const field = description();
  if (!field || !setValue) throw new Error('Missing description field');
  await act(async () => { setValue.call(field, 'Edited description'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  expect(writes).toEqual([{ mode: null, description: 'Edited description' }]);
});

for (const leaves of [false, true]) {
  test(`switching a built-in agent mode back while its first save is running removes the override${leaves ? ' after leaving the agent and coming back' : ''}`, async () => {
    const { disk, writes } = builtInAgentOnDisk();
    let releaseFirstSave = () => {};
    disk.hold = new Promise<void>((resolve) => { releaseFirstSave = resolve; });
    await renderPage();
    await click(modeButton('Subagent'));
    await click(modeButton('Primary'));
    expect(writes).toEqual([{ mode: 'subagent', removeIfEmpty: true }]);
    if (leaves) {
      await act(async () => { useAgentsStore.setState({ selectedAgentName: 'other' }); });
      await act(async () => { useAgentsStore.setState({ selectedAgentName: 'build' }); });
    }
    await act(async () => { releaseFirstSave(); });
    expect(writes.map((write) => write.mode)).toEqual(['subagent', null]);
    expect(disk.stored).toBeNull();
    expect(modeButton('Primary')?.getAttribute('aria-pressed')).toBe('true');
  });
}

test('an agent whose config could not be read says so and reads it again on Retry', async () => {
  let reads = 0;
  const writes: string[] = [];
  const agent = { id: 'flaky', name: 'flaky', displayName: 'flaky', mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'flaky', agentsByDirectory: { __default__: [agent] },
    getAgentByName: () => agent,
    fetchAgentEntity: async () => {
      reads += 1;
      return reads === 1 ? null : { source: 'json', scope: 'user', path: '/flaky.md', legacy: false, config: { description: 'Read on retry' } };
    },
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/config.json' }),
    updateAgent: async (name) => {
      writes.push(name);
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const description = () => container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]');
  expect(container.textContent).toContain('Could not load the agent config.');
  expect(description()?.closest('fieldset')?.disabled).toBe(true);
  await act(async () => { description()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  expect(writes).toEqual([]);

  const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Retry'
    && button.closest('fieldset') === null && button.parentElement?.textContent?.includes('agent config'));
  await act(async () => { retry?.click(); });
  expect(reads).toBe(2);
  expect(container.textContent).not.toContain('Could not load the agent config.');
  expect(description()?.closest('fieldset')?.disabled).toBe(false);
  expect(description()?.value).toBe('Read on retry');
});

test('coming back from a new-agent draft waits for the agent to be read again before it can be edited', async () => {
  const pending: Array<() => void> = [];
  const agent = { id: 'kept', name: 'kept', displayName: 'kept', mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'kept', agentDraft: null, agentsByDirectory: { __default__: [agent] },
    getAgentByName: (name: string) => (name === 'kept' ? agent : undefined),
    fetchAgentEntity: async () => new Promise((resolve) => {
      pending.push(() => resolve({ source: 'json', scope: 'user', path: '/kept.md', legacy: false, config: { description: 'Kept agent' } }));
    }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/config.json' }),
    updateAgent: async () => ({ ok: true }),
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const editable = () => container.querySelector('textarea[rows="2"]')?.closest('fieldset')?.disabled === false;
  await act(async () => { pending.shift()?.(); });
  expect(editable()).toBe(true);

  await act(async () => { useAgentsStore.setState({ agentDraft: { name: 'fresh', scope: 'user', description: 'Draft text' }, selectedAgentName: 'fresh' }); });
  await act(async () => { useAgentsStore.setState({ agentDraft: null, selectedAgentName: 'kept' }); });
  expect(editable()).toBe(false);
  await act(async () => { pending.shift()?.(); });
  expect(editable()).toBe(true);
  expect(container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]')?.value).toBe('Kept agent');
});

const permissionChangeDuringSave = async ({ comeBack, secondChange = false }: { comeBack: boolean; secondChange?: boolean }) => {
  const files = new Map<string, { description: string; permissions: PermissionRule[] }>([
    ['first', { description: 'First agent', permissions: [] }],
    ['second', { description: 'Second agent', permissions: [] }],
  ]);
  const writes: Array<{ name: string; description?: string | null; permissions?: unknown }> = [];
  const held: Array<() => void> = [];
  const agent = (name: string) => ({ id: name, name, displayName: name, mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] });
  useAgentsStore.setState({
    selectedAgentName: 'first', agentDraft: null, agentsByDirectory: { __default__: [agent('first'), agent('second')] },
    getAgentByName: (name: string) => useAgentsStore.getState().agentsByDirectory.__default__?.find((entry) => entry.name === name),
    fetchAgentEntity: async (name: string) => ({ source: 'json', scope: 'user', path: `/${name}.md`, legacy: false,
      config: { description: files.get(name)?.description } }),
    fetchAgentPermissions: async (name: string) => ({ global: [], agent: files.get(name)?.permissions ?? [], effective: [], source: 'json', path: `/${name}.md` }),
    updateAgent: async (name, config) => {
      writes.push({ name, description: config.description, permissions: config.permissions });
      const file = files.get(name);
      if (file && config.description !== undefined) file.description = config.description ?? '';
      if (file && config.permissions) file.permissions = config.permissions;
      if (held.length === 0 && writes.length === 1) await new Promise<void>((resolve) => held.push(resolve));
      return { ok: true };
    },
  });
  await act(async () => { root.render(<StrictMode><I18nProvider><AgentsPage /></I18nProvider></StrictMode>); });
  const description = () => container.querySelector<HTMLTextAreaElement>('textarea[rows="2"]');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  const field = description();
  if (!field || !setValue) throw new Error('Missing description field');
  await act(async () => { setValue.call(field, 'Edited first'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
  expect(writes.map((write) => write.name)).toEqual(['first']);

  const defaultDeny = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Deny' && button.closest('fieldset') === null);
  await act(async () => { defaultDeny()?.click(); });
  await act(async () => { useAgentsStore.setState({ selectedAgentName: 'second' }); });
  if (comeBack) await act(async () => { useAgentsStore.setState({ selectedAgentName: 'first' }); });
  const expected = [{ action: '*', resource: '*', effect: 'deny' }];
  if (secondChange) {
    const shell = [...container.querySelectorAll('span, div')].find((element) => element.children.length === 0 && element.textContent === 'Shell');
    let row = shell?.parentElement ?? null;
    while (row && ![...row.querySelectorAll('button')].some((button) => button.textContent === 'Deny')) row = row.parentElement;
    const shellDeny = [...(row?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Deny');
    if (!shellDeny) throw new Error('Missing the Shell Deny choice');
    await act(async () => { shellDeny.click(); });
    expected.push({ action: 'shell', resource: '*', effect: 'deny' });
  }
  await act(async () => { held[0]?.(); });

  expect(writes.filter((write) => write.permissions !== undefined))
    .toEqual([{ name: 'first', description: undefined, permissions: expected }]);
  expect(files.get('second')?.permissions).toEqual([]);
  return { defaultDeny };
};

test('a permission change made while a save runs is written to its agent after another agent is opened', async () => {
  await permissionChangeDuringSave({ comeBack: false });
});

test('a permission change made while a save runs is written to its agent when the user comes back before the save lands', async () => {
  const { defaultDeny } = await permissionChangeDuringSave({ comeBack: true });
  expect(defaultDeny()?.getAttribute('aria-pressed')).toBe('true');
});

test('a second permission change after coming back keeps the first one', async () => {
  await permissionChangeDuringSave({ comeBack: true, secondChange: true });
});

test('a permission change saves while the agent config is still being read', async () => {
  const writes: Array<{ name: string; keys: string[] }> = [];
  const agent = { id: 'slow', name: 'slow', displayName: 'slow', mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'slow', agentDraft: null, agentsByDirectory: { __default__: [agent] },
    getAgentByName: () => agent,
    fetchAgentEntity: async () => new Promise(() => {}),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/config.json' }),
    updateAgent: async (name, config) => {
      writes.push({ name, keys: Object.keys(config) });
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  expect(container.querySelector('textarea[rows="2"]')?.closest('fieldset')?.disabled).toBe(true);
  const deny = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Deny' && button.closest('fieldset') === null);
  if (!deny) throw new Error('Missing a Deny permission choice');
  await act(async () => { deny.click(); });
  expect(writes).toEqual([{ name: 'slow', keys: ['permissions'] }]);
});

test('temperature, Top P, and Steps save on change without waiting for blur', async () => {
  const writes: Array<{ temperature?: number; top_p?: number; steps?: number | null }> = [];
  const agent = { id: 'nums', name: 'nums', displayName: 'Nums', mode: 'subagent' as const,
    request: { settings: {}, headers: {}, body: {} }, hidden: false, permissions: [] };
  useAgentsStore.setState({
    selectedAgentName: 'nums', agentDraft: null, agentsByDirectory: { __default__: [agent] },
    getAgentByName: () => agent,
    fetchAgentEntity: async () => ({ source: 'json', scope: 'user', path: '/nums.md', legacy: false,
      config: { steps: 20, request: { settings: {}, headers: {}, body: { temperature: 0.5, top_p: 0.9 } } } }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'json', path: '/nums.md' }),
    updateAgent: async (_name, config) => {
      writes.push({ temperature: config.request?.body?.temperature, top_p: config.request?.body?.top_p, steps: config.steps });
      return { ok: true };
    },
  });
  await act(async () => { root.render(<I18nProvider><AgentsPage /></I18nProvider>); });
  const numberInput = (value: string) => [...container.querySelectorAll<HTMLInputElement>('input')]
    .find((entry) => entry.value === value);
  const temperatureInput = numberInput('0.5');
  const topPInput = numberInput('0.9');
  const stepsInput = numberInput('20');
  if (!temperatureInput || !topPInput || !stepsInput) throw new Error('Missing numeric agent fields');
  expect(temperatureInput.closest('fieldset')?.disabled).toBe(false);

  // Stepper click (a button, never a text-input blur) must save the new temperature.
  const increase = temperatureInput.parentElement?.querySelectorAll('button')[1];
  if (!increase) throw new Error('Missing temperature increase button');
  await act(async () => { increase.click(); });
  expect(writes).toEqual([{ temperature: 0.6, top_p: 0.9, steps: 20 }]);

  // Typing a new Top P must save without blurring the field.
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Missing input setter');
  await act(async () => { setValue.call(topPInput, '0.3'); topPInput.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(writes).toEqual([
    { temperature: 0.6, top_p: 0.9, steps: 20 },
    { temperature: 0.6, top_p: 0.3, steps: 20 },
  ]);

  // Stepper click must save the new Steps value.
  const decrease = stepsInput.parentElement?.querySelectorAll('button')[0];
  if (!decrease) throw new Error('Missing steps decrease button');
  await act(async () => { decrease.click(); });
  expect(writes).toEqual([
    { temperature: 0.6, top_p: 0.9, steps: 20 },
    { temperature: 0.6, top_p: 0.3, steps: 20 },
    { temperature: 0.6, top_p: 0.3, steps: 19 },
  ]);
});

test('the pane names the agent the way chat does, keeping the file id for edits', async () => {
  const writes: string[] = [];
  useAgentsStore.setState({
    selectedAgentName: 'build', agentDraft: null,
    agentsByDirectory: { __default__: [{ id: 'build', name: 'build', displayName: 'Race Engineer', request: emptyRequest, hidden: false, permissions: [], mode: 'primary' }] },
    getAgentByName: (name: string) => useAgentsStore.getState().agentsByDirectory.__default__?.find((entry) => entry.name === name),
    fetchAgentEntity: async () => ({ source: 'none', scope: null, path: null, legacy: false, config: {}, revision: 'none' }),
    fetchAgentPermissions: async () => ({ global: [], agent: [], effective: [], source: 'md', path: null, revision: 'none' }),
    updateAgent: async (name) => { writes.push(name); return { ok: true, written: true, revision: 'next' }; },
  });
  await renderPage();
  expect(container.textContent).toContain('Race Engineer');
  await click(modeButton('Subagent'));
  expect(writes).toEqual(['build']);
});
