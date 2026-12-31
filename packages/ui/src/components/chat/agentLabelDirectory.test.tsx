import React, { act } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';

import type { Agent, Session, ToolPart } from '@/lib/opencode/model';
import { installDom } from './engine/native/testing/dom';

const dom = installDom();
const { ParityProviders } = await import('./engine/native/testing/ParityProviders');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { createEmptyDirectoryScopedConfig } = await import('@/stores/config/directorySnapshots');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSelectionStore } = await import('@/sync/selection-store');
const { MobileAgentButton } = await import('./MobileAgentButton');
const { OpenSubtaskButton } = await import('./message/parts/toolRow/OpenSubtaskButton');
const { ScriptBody } = await import('./message/parts/toolRow/ScriptBody');
const { useGitStore } = await import('@/stores/useGitStore');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createTestRuntimeAPIs } = await import('@/contexts/testing/appContexts');
const { SideChatSessionLine } = await import('../layout/SideChatSessionLine');
const { ChatTranscriptDirectoryContext } = await import('./chatColumnSession');

const OWN = '/project';
const OTHER = '/other';
const config = useConfigStore.getState();
const selection = useSelectionStore.getState();
const git = useGitStore.getState();
const agent = (displayName: string): Agent => ({
    id: 'build', name: 'build', displayName, native: true, mode: 'primary', hidden: false,
    request: { settings: {}, headers: {}, body: {} }, permissions: [],
});
const session: Session = {
    id: 'target', projectID: 'project', directory: OTHER, title: 'Target', agent: 'build', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
};
const dispatchPart = (directory: string | undefined): ToolPart => ({
    id: 'script', sessionID: 'session', messageID: 'message', type: 'tool', tool: 'execute', callID: 'script',
    state: {
        status: 'completed', input: { code: 'await tools.openchamber({})' }, time: { start: 1, end: 2 },
        output: JSON.stringify({ ok: true, action: 'session.create', data: { sessionId: 'target', agent: 'build', directory } }),
        metadata: { toolCalls: [{ tool: 'openchamber', status: 'completed', input: { action: 'session.create', parameters: { prompt: 'Go' } } }] },
    },
});

let root: Root;
let container: HTMLElement;
/** `/project` is active; `other` is what the other directory's catalog holds, if it was read. */
const setCatalogs = (own: string, other?: string) => {
    const snapshot = (name: string) => createEmptyDirectoryScopedConfig([], [agent(name)]);
    useConfigStore.setState({
        activeDirectoryKey: OWN, agents: [agent(own)],
        directoryScoped: other ? { [OWN]: snapshot(own), [OTHER]: snapshot(other) } : { [OWN]: snapshot(own) },
    });
};
const render = async (node: React.ReactNode, directory = OWN) => {
    await act(async () => root.render(<ParityProviders sessionId="session" directory={directory}>{node}</ParityProviders>));
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useConfigStore.setState(config, true);
    useSelectionStore.setState(selection, true);
    useGitStore.setState(git, true);
    useGlobalSessionsStore.getState().applySnapshot([], []);
});
afterAll(async () => { await dom.restore(); });

describe('an agent is named by the catalog of the directory it runs in', () => {
    test('the phone badge repaints on a rename and ignores the active project', async () => {
        useConfigStore.setState({ currentAgentName: 'build' });
        setCatalogs('Race Engineer');
        await render(<MobileAgentButton onCycleAgent={() => undefined} onOpenAgentPanel={() => undefined} />);
        expect(container.textContent).toBe('Race Engineer');
        await act(async () => setCatalogs('Chief Mechanic'));
        expect(container.textContent).toBe('Chief Mechanic');

        await act(async () => setCatalogs('Chief Mechanic', 'Strategist'));
        await render(<MobileAgentButton onCycleAgent={() => undefined} onOpenAgentPanel={() => undefined} />, OTHER);
        expect(container.textContent).toBe('Strategist');
    });

    test('a subtask button follows its transcript', async () => {
        setCatalogs('Race Engineer', 'Strategist');
        const button = <ChatTranscriptDirectoryContext.Provider value={OTHER}>
            <OpenSubtaskButton sessionId="child" agent="build" isMobile={false} />
        </ChatTranscriptDirectoryContext.Provider>;
        await render(button);
        const label = () => container.querySelector('button')?.getAttribute('aria-label');
        expect(label()).toBe('Open Strategist subtask');
        await act(async () => setCatalogs('Race Engineer'));
        expect(label()).toBe('Open build subtask');
    });

    test('a side chat follows its session', async () => {
        useGlobalSessionsStore.getState().applySnapshot([session], []);
        setCatalogs('Race Engineer', 'Strategist');
        useGitStore.setState({ ensureStatus: async () => undefined });
        // The line only hands the git API to the status read stubbed above.
        const runtime = Object.defineProperty(createTestRuntimeAPIs(), 'git', { value: {} });
        await render(<RuntimeAPIContext.Provider value={runtime}><SideChatSessionLine sessionId="target" directory={OTHER} /></RuntimeAPIContext.Provider>);
        expect(container.textContent).toContain('Strategist');
        await act(async () => setCatalogs('Race Engineer'));
        expect(container.textContent).toContain('build');
        expect(container.textContent).not.toContain('Race Engineer');
    });

    test('a dispatched session follows its target, and an unknown target borrows nothing', async () => {
        setCatalogs('Race Engineer', 'Strategist');
        await render(<ScriptBody part={dispatchPart(OTHER)} directory={OWN} result={null} changes={null} />);
        expect(container.textContent).toContain('Strategist');
        await render(<ScriptBody part={dispatchPart(undefined)} directory={OWN} result={null} changes={null} />);
        expect(container.textContent).toContain('build');
        expect(container.textContent).not.toContain('Race Engineer');
    });
});
