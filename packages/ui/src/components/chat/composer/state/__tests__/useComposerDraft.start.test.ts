import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { readChatDraft, workDraftComposerKey, writeChatDraft, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { useSessionDraftsStore } from '@/stores/useSessionDraftsStore';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { expectStartChat, keepFromBefore } from '@/sync/start-chat';
import { readLinkedReferences, useLinkedReferenceDrafts } from '../../linkedReferenceDrafts';
import { createComposerText, type ComposerText } from '../composerText';
import { useComposerDraft } from '../useComposerDraft';

const draft: ChatDraftIdentity = { runtimeKey: 'runtime-a', directory: '/repo-a', sessionId: null };
const otherDraft: ChatDraftIdentity = { ...draft, directory: '/repo-b' };
const last: ChatDraftIdentity = { ...draft, sessionId: 'last' };
const picked: ChatDraftIdentity = { ...draft, sessionId: 'picked' };
const file = { url: 'data:text/plain;base64,aGVsbG8=', mimeType: 'text/plain', filename: 'notes.txt' };
const originalDiscard = useSessionDraftsStore.getState().discard;

let close: () => void = () => {};

function openComposer(initial: ChatDraftIdentity = draft) {
    const dom = installHookTestDom();
    const originalRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 0;
    const root = createRoot(dom.container);
    const text: ComposerText = createComposerText(readChatDraft(initial).text);
    const setMessage = (next: string) => text.set(next);
    const confirmedMentionsRef = { current: new Set<string>() };
    const initialDraft = { text: text.get(), identity: initial };
    function Probe({ identity, draftId }: { identity: ChatDraftIdentity; draftId: number | null }) {
        useComposerDraft({ text, setMessage, confirmedMentionsRef, identity, initialDraft, newSessionDraftId: draftId });
        return null;
    }
    const show = (identity: ChatDraftIdentity, draftId: number | null = null) => {
        act(() => { root.render(React.createElement(Probe, { identity, draftId })); });
    };
    show(initial, 1);
    close = () => {
        act(() => { root.unmount(); });
        globalThis.requestAnimationFrame = originalRaf;
        dom.restore();
    };
    return { show, type: (value: string) => act(() => { text.set(value); }), text: () => text.get(), mentions: confirmedMentionsRef };
}

beforeEach(() => {
    getDeferredSafeStorage().removeItem('openchamber.chatDrafts.v2');
    useInputStore.setState({ pendingComposerRestore: null, attachmentDraftKey: null, attachmentDrafts: new Map() });
    useInputStore.getState().clearAttachedFiles();
    expectStartChat(last.runtimeKey, 'last');
});

afterEach(() => {
    close();
    close = () => {};
    useSessionDraftsStore.setState({ discard: originalDiscard });
});

describe('text typed while the app is still opening its chat', () => {
    test('is in that chat with its files, and the new chat is left empty', () => {
        const composer = openComposer();
        composer.type('send me now');
        useInputStore.getState().addRestoredAttachment(file);
        composer.show(last);
        expect(composer.text()).toBe('send me now');
        expect(readChatDraft(last).text).toBe('send me now');
        expect(readChatDraft(draft).text).toBe('');
        expect(useInputStore.getState().attachedFiles.map((attached) => attached.filename)).toEqual(['notes.txt']);
    });

    test('comes after what the chat already held', () => {
        writeChatDraft(last, 'half a reply', []);
        const composer = openComposer();
        composer.type('send me now');
        composer.show(last);
        expect(composer.text()).toBe('half a reply\n\nsend me now');
    });

    test('leaves an older unsent new chat where it was', () => {
        writeChatDraft(draft, 'old idea', []);
        const composer = openComposer();
        composer.type('old idea and more');
        composer.show(last);
        expect(composer.text()).toBe('and more');
        expect(readChatDraft(draft).text).toBe('old idea');
    });

    test('an older unsent new chat nobody touched moves nothing', () => {
        writeChatDraft(draft, 'old idea', []);
        const composer = openComposer();
        composer.show(last);
        expect(composer.text()).toBe('');
        expect(readChatDraft(draft).text).toBe('old idea');
    });

    test('a chat the person picks instead takes nothing, nor does a later chat', () => {
        const composer = openComposer();
        composer.type('for a new chat');
        composer.show(picked);
        expect(composer.text()).toBe('');
        composer.show(draft, 2);
        expect(composer.text()).toBe('for a new chat');
        composer.show(last);
        expect(composer.text()).toBe('');
        expect(readChatDraft(draft).text).toBe('for a new chat');
    });

    test('a new chat the person opens keeps its text', () => {
        const composer = openComposer();
        useSessionUIStore.getState().openNewSessionDraft({ target: 'chat' });
        composer.show(otherDraft, 2);
        composer.type('for a new chat');
        composer.show(last);
        expect(composer.text()).toBe('');
        expect(readChatDraft(otherDraft).text).toBe('for a new chat');
    });

    test('follows the new chat to its folder and to the one that replaces it', () => {
        writeChatDraft(otherDraft, 'older', []);
        const composer = openComposer();
        composer.type('send');
        composer.show(otherDraft, 1);
        composer.type('older\n\nsend me');
        const replacing = { ...draft, directory: '/repo-c' };
        composer.show(replacing, 2);
        expect(composer.text()).toBe('send me');
        composer.type('send me now');
        composer.show(last);
        expect(composer.text()).toBe('send me now');
        expect([otherDraft, replacing].map((identity) => readChatDraft(identity).text)).toEqual(['older', '']);
    });

    test('never reaches another server, but survives the wait for the first one', () => {
        const composer = openComposer({ ...draft, runtimeKey: 'mobile-disconnected' });
        composer.type('send me now');
        composer.show(draft, 2);
        expect(composer.text()).toBe('send me now');
        expectStartChat('runtime-b', 'last');
        composer.show({ ...last, runtimeKey: 'runtime-b' });
        expect(composer.text()).toBe('');
        expect(readChatDraft(draft).text).toBe('send me now');
    });

    test('leaves no draft row behind in the sidebar', () => {
        const discarded: string[] = [];
        useSessionDraftsStore.setState({ discard: async (draftId) => { discarded.push(draftId); } });
        const composer = openComposer({ ...draft, sessionId: workDraftComposerKey('work-1') });
        composer.type('send me now');
        composer.show(last);
        expect(composer.text()).toBe('send me now');
        expect(discarded).toEqual(['work-1']);
    });

    const overOldText: [string, string[], string][] = [
        ['fix', ['f', 'fi', 'fix', 'fix the tests'], 'fix the tests'],
        ['при', ['п', 'пр', 'привіт, як справи'], 'привіт, як справи'],
        ['fix the login bug', ['f', 'fix the login page'], 'fix the login page'],
        ['hi', ['h', 'hello there'], 'hello there'],
        ['old idea here', ['o'], 'o'],
        ['old idea here', ['old'], ''],
        ['old idea', ['old idea more', 'old id'], ''],
        ['old idea', ['say old idea', 'say old idea now'], 'say  now'],
    ];
    for (const [old, steps, moved] of overOldText) {
        test(`old text "${old}" edited to "${steps.at(-1)}" moves "${moved}"`, () => {
            writeChatDraft(draft, old, []);
            const composer = openComposer();
            for (const step of steps) composer.type(step);
            composer.show(last);
            expect(composer.text()).toBe(moved);
            expect(readChatDraft(draft).text).toBe(moved ? old : steps.at(-1)!);
        });
    }

    test('a file kept from an older unsent new chat stays there, a file added now moves', () => {
        const composer = openComposer();
        const input = useInputStore.getState();
        input.addRestoredAttachment({ ...file, filename: 'old.txt' });
        keepFromBefore(input.getAttachedFiles(draft));
        input.addRestoredAttachment(file);
        composer.show(last);
        const names = (target: ChatDraftIdentity) => input.getAttachedFiles(target).map((attached) => attached.filename);
        expect([names(draft), names(last)]).toEqual([['old.txt'], ['notes.txt']]);
    });

    test('takes its picked mentions and linked issues along', () => {
        const issue = { kind: 'repository-issue' as const, number: 7, title: 'Bug', url: 'https://example.test/7', contextText: 'Bug' };
        const composer = openComposer();
        useLinkedReferenceDrafts.getState().set([issue], draft);
        composer.mentions.current = new Set(['Makefile', 'gone.txt']);
        composer.type('see @Makefile');
        composer.show(last);
        expect([...composer.mentions.current]).toEqual(['Makefile']);
        expect([...readChatDraft(last).confirmedMentions]).toEqual(['Makefile']);
        expect([readLinkedReferences(draft), readLinkedReferences(last)]).toEqual([[], [issue]]);
        useLinkedReferenceDrafts.getState().clear(last);
    });
});
