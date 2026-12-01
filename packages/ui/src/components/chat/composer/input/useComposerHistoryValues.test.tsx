import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { Message, Part } from '@/lib/opencode/model';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { InputHistoryEntry } from '@/stores/useInputHistoryStore';
import { buildUserMessageHistorySnapshot, type UserMessageHistorySnapshot } from '@/sync/user-message-history';
import { useMessageHistory, type MessageHistory, type MessageHistoryValue } from '../state/useMessageHistory';
import { useComposerHistoryValues } from './useComposerHistoryValues';

// SAFETY: recall reads only id, role and time.created; the rest of a user message is irrelevant here.
const userMessage = (id: string, created: number): Message => ({
    id,
    role: 'user',
    sessionID: 'ses_1',
    time: { created },
} as Message);

const shellMessage = (id: string, command: string, created: number): Message => ({
    id,
    role: 'shell',
    sessionID: 'ses_1',
    shellID: `sh_${id}`,
    command,
    status: 'exited',
    time: { created },
});

// SAFETY: recall reads only a part's type and text.
const textPart = (id: string, text: string): Part => ({ id, type: 'text', text } as Part);

const ENTRIES: InputHistoryEntry[] = [{
    text: 'review notes',
    attachmentKeys: ['notes'],
    restorableAttachments: [{
        key: 'notes',
        source: 'file-url',
        filename: 'notes.txt',
        mimeType: 'text/plain',
        size: 5,
        reference: 'file:///repo/notes.txt',
        path: '/repo/notes.txt',
    }],
    submittedAt: 20_000,
}];

const prompt = userMessage('user_1', 10);
const promptParts = { user_1: [textPart('part_1', 'explain this repo')] };

type ComposerProps = Omit<Parameters<typeof useComposerHistoryValues>[0], 'transcript'>;
const DEFAULT_PROPS: ComposerProps = { inputMode: 'normal', scope: 'session', entries: ENTRIES };

describe('useComposerHistoryValues', () => {
    let root: Root;
    let history: MessageHistory<AttachedFile> | null;
    let values: ReturnType<typeof useComposerHistoryValues> | null;
    let render: (transcript: UserMessageHistorySnapshot, props?: Partial<ComposerProps>) => void;
    let restoreGlobals: () => void;

    const step = (
        move: (nav: MessageHistory<AttachedFile>) => MessageHistoryValue<AttachedFile> | null,
    ): MessageHistoryValue<AttachedFile> | null => {
        let value: MessageHistoryValue<AttachedFile> | null = null;
        act(() => {
            if (!history) throw new Error('composer history is not mounted');
            value = move(history);
        });
        return value;
    };

    beforeEach(() => {
        const dom = new Window();
        const globals = { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true };
        const descriptors = Object.getOwnPropertyDescriptors(globalThis);
        Object.assign(globalThis, globals);
        restoreGlobals = () => {
            for (const key of Object.keys(globals)) {
                const descriptor = descriptors[key];
                if (descriptor) Object.defineProperty(globalThis, key, descriptor);
                else Reflect.deleteProperty(globalThis, key);
            }
        };
        root = createRoot(document.createElement('div'));
        history = null;
        values = null;
        const Composer = ({ transcript, inputMode, scope, entries }: ComposerProps & { transcript: UserMessageHistorySnapshot }) => {
            values = useComposerHistoryValues({ inputMode, scope, transcript, entries });
            history = useMessageHistory(values, 'session');
            return null;
        };
        render = (transcript, props) => {
            act(() => root.render(<Composer transcript={transcript} {...DEFAULT_PROPS} {...props} />));
        };
    });

    afterEach(() => {
        act(() => root.unmount());
        restoreGlobals();
    });

    test('a shell command arriving keeps normal recall and its edits in place', () => {
        const first = buildUserMessageHistorySnapshot(
            { session: [], message: { ses_1: [prompt] }, part: promptParts },
            'ses_1',
        );
        render(first);

        const recalled = step((nav) => nav.older({ text: 'live draft', attachments: [] }));
        expect(recalled?.text).toBe('review notes');
        expect(recalled?.attachments.map((file) => file.filename)).toEqual(['notes.txt']);
        const edited: MessageHistoryValue<AttachedFile> = { text: 'review notes, edited', attachments: recalled?.attachments ?? [] };

        const second = buildUserMessageHistorySnapshot(
            { session: [], message: { ses_1: [prompt, shellMessage('shell_1', 'git status', 30)] }, part: promptParts },
            'ses_1',
            first,
        );
        render(second);

        const older = step((nav) => nav.older(edited));
        const back = step((nav) => nav.newer({ text: 'explain this repo', attachments: [] }));
        const draft = step((nav) => nav.newer(back ?? edited));

        expect(older?.text).toBe('explain this repo');
        expect(back).toEqual(edited);
        expect(draft?.text).toBe('live draft');
    });

    test('a prompt sent elsewhere keeps shell recall values in place', () => {
        const transcript = buildUserMessageHistorySnapshot(
            { session: [], message: { ses_1: [prompt, shellMessage('shell_1', 'git status', 30)] }, part: promptParts },
            'ses_1',
        );
        render(transcript, { inputMode: 'shell', scope: 'global' });
        const before = values;
        expect(before?.map((value) => value.text)).toEqual(['git status']);

        render(transcript, { inputMode: 'shell', scope: 'global', entries: [...ENTRIES, { ...ENTRIES[0], text: 'another prompt', submittedAt: 40_000 }] });

        expect(values).toBe(before);
    });
});
