import { expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { PinnedSelection } from './useChatColumnSelection';

const directory = '/repo';
const parent: PinnedSelection = { sessionId: 'ses_parent', directory };

test('an extension that opens the side chat\'s own session again brings it back from a subtask', async () => {
    const dom = installDom(() => new Promise<Response>(() => {}));
    const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
    const { useChatColumnSelection } = await import('./useChatColumnSelection');
    const { releaseMessageFocusOutside, requestGuestSessionFocus } = await import('@/lib/router/messageFocus');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const projects = useProjectsStore.getState().projects;
    // A side chat shows only sessions of a folder the app knows.
    useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
    let column: ReturnType<typeof useChatColumnSelection> | null = null;
    const Column = () => {
        column = useChatColumnSelection({ pinnedSession: parent, autoOpenDraft: false });
        return null;
    };
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    jest.useFakeTimers();
    // A column holds the session it showed for a moment while the next one loads.
    const shown = async () => {
        for (let round = 0; round < 3; round += 1) await act(async () => { jest.advanceTimersByTime(500); });
        return column?.currentSessionId;
    };
    const openSubtask = () => act(async () => column?.setPinnedSelection({ sessionId: 'ses_child', directory }));
    try {
        await act(async () => root.render(<ParityProviders sessionId="ses_main" directory={directory}><Column /></ParityProviders>));
        expect(await shown()).toBe('ses_parent');
        await openSubtask();
        expect(await shown()).toBe('ses_child');

        await act(async () => requestGuestSessionFocus('ses_parent', 'msg_1'));
        expect(await shown()).toBe('ses_child');
        await act(async () => requestGuestSessionFocus('ses_parent', 'msg_1', 'side'));
        expect(await shown()).toBe('ses_parent');

        // The request is still pending; it must not pull the reader back a second time.
        await openSubtask();
        expect(await shown()).toBe('ses_child');
    } finally {
        jest.useRealTimers();
        releaseMessageFocusOutside(null, true);
        releaseMessageFocusOutside(null);
        await act(async () => root.unmount());
        useProjectsStore.setState({ projects });
        await dom.restore();
    }
});
