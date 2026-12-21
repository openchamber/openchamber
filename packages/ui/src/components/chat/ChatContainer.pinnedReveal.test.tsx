import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Message, Part } from '@/lib/opencode/model';
import type { ProjectNote } from '@/lib/projectContextApi';

const directory = '/repo';
const sessionID = 'ses_lead';

const answer = (input: Request | string | URL): Promise<Response> => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (pathname === `/api/session/${sessionID}/message/msg_3`) {
        return Promise.resolve(Response.json({ data: { id: 'msg_3', type: 'user', text: 'Scheduled check', time: { created: 4 } } }));
    }
    return new Promise<Response>(() => {});
};

type Lead = { host: HTMLElement; settle: () => Promise<void>; pressed: (name: string) => string | null | undefined };

const withLead = async (extra: React.ReactNode, run: (lead: Lead) => Promise<void>) => {
    const dom = installDom(answer);
    const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
    const { ChatContainer } = await import('./ChatContainer');
    const { MobileWorkspaceContext } = await import('@/lib/mobileWorkspaceTabs');
    const { releaseMessageFocusOutside } = await import('@/lib/router/messageFocus');
    const { withSessionLead } = await import('@/lib/sessionLead');
    const { useUIStore } = await import('@/stores/useUIStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { getSyncChildStores } = await import('@/sync/sync-refs');
    const sessionBefore = useSessionUIStore.getState();
    const projectsBefore = useProjectsStore.getState();
    const mobileBefore = useUIStore.getState().isMobile;
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const settle = async () => {
        for (let round = 0; round < 40; round += 1) await act(async () => { await Promise.resolve(); });
    };
    try {
        useUIStore.setState({ isMobile: true });
        useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
        useSessionUIStore.setState({ currentSessionId: sessionID, currentSessionDirectory: directory });
        await act(async () => root.render(
            <ParityProviders sessionId={sessionID} directory={directory}>
                <MobileWorkspaceContext.Provider value={null}>
                    <ChatContainer readOnly active autoOpenDraft={false} />
                </MobileWorkspaceContext.Provider>
                {extra}
            </ParityProviders>,
        ));
        const messages: Message[] = [
            { id: 'msg_1', sessionID, role: 'user', time: { created: 1 } },
            { id: 'msg_2', sessionID, role: 'assistant', agent: 'build', providerID: 'p', modelID: 'm', time: { created: 2, completed: 3 } },
            { id: 'msg_3', sessionID, role: 'user', time: { created: 4 }, metadata: { schedule: { id: 'nightly' } } },
            { id: 'msg_4', sessionID, role: 'assistant', agent: 'build', providerID: 'p', modelID: 'm', time: { created: 5, completed: 6 } },
        ];
        const text = (messageID: string, value: string): Part[] => [{ id: `prt_${messageID}`, sessionID, messageID, type: 'text', text: value }];
        const store = getSyncChildStores().ensureChild(directory, { bootstrap: false });
        await act(async () => store.setState({
            session: [{
                id: sessionID, directory, projectID: 'repo', title: 'Lead', time: { created: 1, updated: 1 },
                cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
                metadata: withSessionLead({
                    openchamber: { context_obligatory_messages: [{ id: 'msg_3', createdAt: 4, role: 'user' }] },
                }, true, 1),
            }],
            message: { [sessionID]: messages },
            part: {
                msg_1: text('msg_1', 'What is next?'),
                msg_2: text('msg_2', 'The release.'),
                msg_3: text('msg_3', 'Scheduled check'),
                msg_4: text('msg_4', 'The build is green.'),
            },
        }));
        await settle();

        const pressed = (name: string) => host.querySelector(`[data-lead-${name}]`)?.getAttribute('aria-pressed');
        expect([pressed('chat'), pressed('activity')]).toEqual(['true', 'false']);

        await run({ host, settle, pressed });
    } finally {
        // The chosen view and a focus still on its way outlive the column.
        releaseMessageFocusOutside(null);
        await act(async () => host.querySelector<HTMLElement>('[data-lead-chat]')?.click());
        await act(async () => root.unmount());
        useUIStore.setState({ isMobile: mobileBefore });
        useSessionUIStore.setState(sessionBefore);
        useProjectsStore.setState(projectsBefore);
        await dom.restore();
    }
};

test('in a lead, going to a pinned message the Chat view hides switches to Activity', () => withLead(null, async ({ host, settle, pressed }) => {
    const { readMessageFocusInFlight } = await import('@/lib/router/messageFocus');
    const row = host.querySelector<HTMLElement>('[data-pinned-row] button');
    if (!row) throw new Error('The pinned row is not on screen');
    await act(async () => row.click());
    await settle();
    const item = [...document.querySelectorAll<HTMLElement>('#mobile-overlay-root button')]
        .find((button) => button.getAttribute('aria-label') === 'Go to message: Scheduled check');
    if (!item) throw new Error('The sheet does not list the pinned message');
    await act(async () => item.click());
    await settle();

    expect([pressed('chat'), pressed('activity')]).toEqual(['false', 'true']);
    expect(readMessageFocusInFlight(sessionID)).toBe('msg_3');
}));

test('in a lead, "From chat" on a note taken from a message the Chat view hides lands on it in Activity', async () => {
    const { NotesSection } = await import('@/components/session/project-context/NotesSection');
    const { peekMessageFocus } = await import('@/lib/router/messageFocus');
    const note: ProjectNote = {
        id: 'note', body: 'The nightly check', source: 'selection', pinned: false, createdAt: 1, updatedAt: 1,
        origin: { sessionId: sessionID, messageId: 'msg_3' },
    };
    const notes = (
        <section data-notes="">
            <NotesSection projectRef={{ id: 'repo', path: directory }} notes={[note]} disabled={false} query="" pinnedNoteIds={new Set()}
                onTogglePinned={async () => true} openNoteId={null} onOpenNote={() => {}} split={false} />
        </section>
    );
    await withLead(notes, async ({ host, settle, pressed }) => {
        const link = [...host.querySelectorAll<HTMLElement>('[data-notes] button')].find((button) => button.textContent?.trim() === 'From chat');
        if (!link) throw new Error('The note has no link to its chat');
        await act(async () => link.click());
        await settle();

        expect([pressed('chat'), pressed('activity')]).toEqual(['false', 'true']);
        expect(peekMessageFocus(sessionID)?.messageId).toBe('msg_3');
    });
});
