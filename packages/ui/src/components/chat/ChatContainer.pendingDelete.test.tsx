import { expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';

const directory = '/repo';
const sessionID = 'ses_side';

test('a side chat takes no message while its session waits on a delete, and gets its draft back on Undo', async () => {
    const dom = installDom(() => new Promise<Response>(() => {}));
    const { EditorView } = await import('@codemirror/view');
    const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
    const { ChatContainer } = await import('./ChatContainer');
    const { Toaster } = await import('@/components/ui/sonner');
    const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
    const { createWebAPIs } = await import('../../../browser/src/api');
    const runtime = createWebAPIs();
    const { deleteSessionsAfterUndo } = await import('@/components/session/sidebar/sessions/sessionSubtreeActions');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { getSyncChildStores } = await import('@/sync/sync-refs');
    const projectsBefore = useProjectsStore.getState();
    const sessionBefore = useSessionUIStore.getState();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const settle = async () => {
        for (let round = 0; round < 40; round += 1) await act(async () => { await Promise.resolve(); });
    };
    const editor = () => {
        const content = host.querySelector<HTMLElement>('.cm-content');
        return content ? EditorView.findFromDOM(content) : null;
    };
    const undoButton = () => host.querySelector<HTMLElement>('[data-sonner-toast] [data-action]');
    try {
        useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
        useSessionUIStore.setState({ currentSessionId: 'ses_main', currentSessionDirectory: directory });
        await act(async () => root.render(
            <ParityProviders sessionId={sessionID} directory={directory}>
                <RuntimeAPIContext.Provider value={runtime}>
                    <ChatContainer pinnedSession={{ sessionId: sessionID, directory }} active autoOpenDraft={false} />
                </RuntimeAPIContext.Provider>
                <Toaster />
            </ParityProviders>,
        ));
        await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({
            session: [{
                id: sessionID, directory, projectID: 'repo', title: 'Side', time: { created: 1, updated: 1 },
                cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            }],
            message: { [sessionID]: [] },
        }));
        await settle();
        await act(async () => editor()?.dispatch({ changes: { from: 0, insert: 'half a thought' } }));
        expect(editor()?.state.doc.toString()).toBe('half a thought');

        jest.useFakeTimers();
        let outcome: ReturnType<typeof deleteSessionsAfterUndo> | undefined;
        await act(async () => {
            outcome = deleteSessionsAfterUndo({
                ids: [sessionID], message: 'Deleted', remove: async (ids) => ({ deletedIds: ids, failedIds: [] }),
            }, (key) => key);
        });
        await act(async () => { jest.advanceTimersByTime(100); });
        await settle();
        expect(editor() === null).toBe(true);
        expect(host.textContent).toContain('Session deleted');

        await act(async () => undoButton()?.click());
        await settle();
        expect(await outcome).toBeNull();
        expect(editor()?.state.doc.toString()).toBe('half a thought');
        expect(host.textContent).not.toContain('Session deleted');
        expect(useSessionUIStore.getState().currentSessionId).toBe('ses_main');
    } finally {
        undoButton()?.click();
        jest.useRealTimers();
        await act(async () => root.unmount());
        useProjectsStore.setState(projectsBefore);
        useSessionUIStore.setState(sessionBefore);
        await dom.restore();
    }
}, 30000);
