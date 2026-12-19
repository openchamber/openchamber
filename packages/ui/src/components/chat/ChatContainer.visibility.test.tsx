import { expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Message, Part } from '@/lib/opencode/model';

test('a running chat stops its animations while covered and resumes them when shown again', async () => {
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
    const directory = '/repo';
    const sessionID = 'ses_covered';
    jest.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const draw = (active: boolean) => act(async () => root.render(
        <ParityProviders sessionId={sessionID} directory={directory}><ChatContainer readOnly active={active} autoOpenDraft={false} /></ParityProviders>,
    ));
    const shimmering = (scope: string) => host.querySelectorAll(`${scope} [data-oc-shimmer]`).length;
    const inTranscript = () => shimmering('[data-scrollbar="chat"]');
    const inPills = () => shimmering('[data-composer-riders]');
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
            msg_2: [{
                id: 'prt_2', callID: 'prt_2', sessionID, messageID: 'msg_2', type: 'tool', tool: 'bash',
                state: { status: 'running', input: { command: 'sleep 100' }, time: { start: created + 2 } },
            }],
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
        expect(inTranscript()).toBeGreaterThan(0);
        expect(inPills()).toBeGreaterThan(0);

        await draw(false);
        expect([inTranscript(), inPills()]).toEqual([0, 0]);

        await draw(true);
        expect(inTranscript()).toBeGreaterThan(0);
        expect(inPills()).toBeGreaterThan(0);
    } finally {
        await act(async () => root.unmount());
        jest.useRealTimers();
        useSessionDisplayStore.setState({ animatedActivityIndicators: animatedBefore });
        useSessionUIStore.setState(sessionBefore);
        useProjectsStore.setState(projectsBefore);
        await dom.restore();
    }
});
