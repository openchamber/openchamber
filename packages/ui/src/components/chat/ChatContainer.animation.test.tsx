import { expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Message, Part, PermissionRequest } from '@/lib/opencode/model';

const directory = '/repo';
const sessionID = 'ses_covered';
const running = (id: string, tool: string, input: Record<string, string>): Part => ({
    id, callID: id, sessionID, messageID: 'msg_2', type: 'tool', tool,
    state: { status: 'running', input, time: { start: Date.now() } },
});

type Chat = {
    host: HTMLElement;
    draw: (active: boolean) => Promise<void>;
    ask: (callIDs: string[]) => Promise<void>;
};

async function withRunningChat(tools: () => Part[], check: (chat: Chat) => Promise<void>) {
    const dom = installDom(() => new Promise<Response>(() => {}));
    const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
    const { ChatContainer } = await import('./ChatContainer');
    const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { getSyncChildStores } = await import('@/sync/sync-refs');
    const animatedBefore = useSessionDisplayStore.getState().animatedActivityIndicators;
    const sessionBefore = useSessionUIStore.getState();
    const projectsBefore = useProjectsStore.getState();
    jest.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const draw = (active: boolean) => act(async () => root.render(
        <ParityProviders sessionId={sessionID} directory={directory}><ChatContainer readOnly active={active} autoOpenDraft={false} /></ParityProviders>,
    ));
    try {
        useSessionDisplayStore.setState({ animatedActivityIndicators: true });
        useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
        useSessionUIStore.setState({ currentSessionId: sessionID, currentSessionDirectory: directory });
        await draw(true);
        const created = Date.now() - 5_000;
        const messages: Message[] = [
            { id: 'msg_1', sessionID, role: 'user', time: { created } },
            { id: 'msg_2', sessionID, role: 'assistant', agent: 'build', providerID: 'p', modelID: 'm', time: { created: created + 1 } },
        ];
        const parts = {
            msg_1: [{ id: 'prt_1', sessionID, messageID: 'msg_1', type: 'text', text: 'Run it.' }],
            msg_2: tools(),
        } satisfies Record<string, Part[]>;
        const store = getSyncChildStores().ensureChild(directory, { bootstrap: false });
        await act(async () => store.setState({
            session: [{
                id: sessionID, directory, projectID: 'repo', title: 'Covered', time: { created, updated: created },
                cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            }],
            session_status: { [sessionID]: { type: 'busy' } },
            message: { [sessionID]: messages },
            part: parts,
        }));
        await act(async () => { jest.advanceTimersByTime(600); });
        await check({
            host,
            draw,
            ask: (callIDs) => act(async () => store.setState({
                permission: {
                    [sessionID]: callIDs.map((id): PermissionRequest => ({
                        id: `per_${id}`, sessionID, action: 'shell', resources: ['*'], source: { type: 'tool', messageID: 'msg_2', id },
                    })),
                },
            })),
        });
    } finally {
        await act(async () => root.unmount());
        jest.useRealTimers();
        useSessionDisplayStore.setState({ animatedActivityIndicators: animatedBefore });
        useSessionUIStore.setState(sessionBefore);
        useProjectsStore.setState(projectsBefore);
        await dom.restore();
    }
}

test('a running chat stops its animations while covered and resumes them when shown again', async () => {
    await withRunningChat(() => [running('run', 'bash', { command: 'sleep 100' })], async ({ host, draw }) => {
        const shimmering = (scope: string) => host.querySelectorAll(`${scope} [data-oc-shimmer]`).length;
        const inTranscript = () => shimmering('[data-scrollbar="chat"]');
        const inPills = () => shimmering('[data-composer-riders]');
        expect(inTranscript()).toBeGreaterThan(0);
        expect(inPills()).toBeGreaterThan(0);

        await draw(false);
        expect([inTranscript(), inPills()]).toEqual([0, 0]);

        await draw(true);
        expect(inTranscript()).toBeGreaterThan(0);
        expect(inPills()).toBeGreaterThan(0);
    });
});

const calls: Array<[title: string, tool: string, input: Record<string, string>]> = [
    ['Bash', 'bash', { command: 'sleep 100' }],
    ['Read File', 'read', { filePath: '/repo/a.ts' }],
];

for (const [title, tool, input] of calls) {
    test(`a ${title} title stays still while its own call waits for permission`, async () => {
        await withRunningChat(() => [running('call', tool, input)], async ({ host, ask }) => {
            const titles = () => [...host.querySelectorAll('[data-scrollbar="chat"] [data-oc-shimmer][title]')].map((node) => node.textContent);
            expect(titles()).toEqual([title]);

            await ask(['another-call']);
            expect(titles()).toEqual([title]);

            await ask(['call']);
            expect(host.querySelector(`[data-scrollbar="chat"] [title="${title}"]`)).not.toBeNull();
            expect(titles()).toEqual([]);

            await ask([]);
            expect(titles()).toEqual([title]);
        });
    });
}
