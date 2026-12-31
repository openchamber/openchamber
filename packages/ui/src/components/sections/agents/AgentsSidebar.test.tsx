import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import type { Root } from 'react-dom/client';
import type { Agent } from '@/lib/opencode/model';
import { installDom } from '@/components/chat/engine/native/testing/dom';

const dom = installDom();
// React checks for input events once, when it loads.
const { createRoot } = await import('react-dom/client');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { testThemeContext } = await import('@/contexts/testing/appContexts');
const { I18nProvider } = await import('@/lib/i18n');
const { SettingsDirectoryContext } = await import('@/hooks/useSettingsDirectory');
const { useAgentsStore } = await import('@/stores/useAgentsStore');
const { toast } = await import('@/components/ui');
const { AgentsSidebar } = await import('./AgentsSidebar');

const DIRECTORY = '/workspace/project';
const store = useAgentsStore.getState();
const agent = (name: string, displayName: string): Agent => ({
    id: name, name, displayName, native: false, mode: 'subagent', hidden: false,
    request: { settings: {}, headers: {}, body: {} }, permissions: [],
});
const engineer = agent('build', 'Race Engineer');
const namesake = agent('build-two', 'Race Engineer');

let root: Root;
let container: HTMLElement;
let calls: unknown[][];

beforeEach(async () => {
    calls = [];
    useAgentsStore.setState({
        agentsByDirectory: { [DIRECTORY]: [engineer, namesake] },
        knownAgentsByDirectory: { [DIRECTORY]: [engineer, namesake] },
        disabledAgentsByDirectory: {},
        loadAgents: async () => true,
        loadDisabledAgents: async () => true,
        updateAgent: async (name, change) => { calls.push(['update', name, change]); return { ok: true }; },
        deleteAgent: async (name) => { calls.push(['delete', name]); return { ok: true }; },
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(
        <ThemeSystemContext.Provider value={testThemeContext}><I18nProvider><SettingsDirectoryContext.Provider value={DIRECTORY}><AgentsSidebar /></SettingsDirectoryContext.Provider></I18nProvider></ThemeSystemContext.Provider>,
    ));
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useAgentsStore.setState(store, true);
});
afterAll(async () => { await dom.restore(); });

const disable = (known: Agent[]) => act(async () => useAgentsStore.setState({
    agentsByDirectory: { [DIRECTORY]: [namesake] },
    knownAgentsByDirectory: { [DIRECTORY]: known },
    disabledAgentsByDirectory: { [DIRECTORY]: [{ name: 'build', scope: 'user', path: null }] },
}));
const chooseAction = async (label: string) => {
    const row = [...container.querySelectorAll<HTMLElement>('.group')].find((element) => element.textContent?.includes('Race Engineer'));
    await act(async () => {
        row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) => element.textContent?.includes(label));
    if (!item) throw new Error(`Expected the ${label} action`);
    await act(async () => item.click());
};
const renameTo = async (name: string) => {
    await chooseAction('Rename');
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input');
    if (!input) throw new Error('Expected the new name field');
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')?.set?.call(input, name);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => button.textContent === 'Rename')?.click());
};
const enableButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find((button) => button.textContent === 'Enable');
const search = async (value: string) => {
    const input = container.querySelector('input');
    if (!input) throw new Error('Expected the search field');
    await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
};

test('a switched-off agent keeps its known name, is found by name and id, and is enabled by id', async () => {
    await disable([namesake, engineer]);
    expect(enableButton()?.getAttribute('aria-label')).toContain('Race Engineer');
    for (const query of ['Race Engineer', 'build']) {
        await search(query);
        expect(Boolean(enableButton())).toBe(true);
    }
    await search('strategist');
    expect(Boolean(enableButton())).toBe(false);
    await search('');
    await act(async () => enableButton()?.click());
    expect(calls).toEqual([['update', 'build', { disabled: false }]]);
});

test('a duplicate whose config cannot be read says so', async () => {
    const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
        await act(async () => useAgentsStore.setState({ fetchAgentEntity: async () => null }));
        await chooseAction('Duplicate');
        expect(error.mock.calls.map(([message]) => message)).toEqual(['Could not load the agent config.']);
    } finally {
        error.mockRestore();
    }
});

test('a switched-off agent nobody named shows its id', async () => {
    await disable([namesake]);
    expect(enableButton()?.getAttribute('aria-label')).toContain('build');
    expect(enableButton()?.getAttribute('aria-label')).not.toContain('Race Engineer');
});

test('renaming an agent whose file sets no mode keeps the mode it runs with', async () => {
    await act(async () => useAgentsStore.setState({
        agentsByDirectory: { [DIRECTORY]: [{ ...engineer, mode: 'primary' }, namesake] },
        fetchAgentEntity: async () => ({ source: 'md', scope: 'user', path: '/agents/build.md', legacy: false, config: {} }),
        createAgent: async (config) => { calls.push(['create', config.name, config.mode]); return { ok: true }; },
    }));
    await renameTo('planner');
    expect(calls).toEqual([['create', 'planner', 'primary'], ['delete', 'build']]);
});

test('deleting one of two namesakes names its id and deletes by id', async () => {
    const row = [...container.querySelectorAll<HTMLElement>('.group')].filter((element) => element.textContent?.includes('Race Engineer'))[1];
    await act(async () => {
        row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) => element.textContent?.includes('Delete'));
    await act(async () => item?.click());
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Race Engineer (build-two)');
    await act(async () => [...dialog?.querySelectorAll('button') ?? []].find((button) => button.textContent === 'Delete')?.click());
    expect(calls).toEqual([['delete', 'build-two']]);
});

test('a rename that cannot remove the old agent says so', async () => {
    const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
        await act(async () => useAgentsStore.setState({
            fetchAgentEntity: async () => ({ source: 'json', scope: 'user', path: '/opencode.json', legacy: false, config: { mode: 'subagent' } }),
            createAgent: async () => ({ ok: true }),
            deleteAgent: async () => { throw new Error('User agent build not found'); },
        }));
        await renameTo('planner');
        expect(error.mock.calls.map(([message]) => message)).toEqual(['Failed to remove old agent after rename']);
    } finally {
        error.mockRestore();
    }
});
