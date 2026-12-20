import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { createComposerText } from '../../composer/state/composerText';
import { useComposerCompletions } from './useComposerCompletions';

describe('useComposerCompletions handleSnippetDraftSaved', () => {
    let dom: ReturnType<typeof installHookTestDom>;
    let root: Root;

    beforeEach(() => {
        dom = installHookTestDom();
        root = createRoot(document.createElement('div'));
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        dom.restore();
    });

    test('does not mutate a different composer draft when the column switches before Quick Create saves', async () => {
        const composerText = createComposerText('draft A #ship');
        const written: string[] = [];
        const identityRef = {
            current: { runtimeKey: 'host:a', directory: '/repo-a', sessionId: 'ses-a' },
        };
        let savedHandler!: (name: string) => void;

        function Harness() {
            const { handleSnippetDraftSaved } = useComposerCompletions({
                editorState: { composerRef: { current: null } },
                autocompleteState: {
                    completingMentionRef: { current: false },
                    closeAutocomplete: () => {},
                    openAutocomplete: 'snippet',
                    autocompleteQuery: 'ship',
                },
                draftText: {
                    confirmedMentionsRef: { current: new Set() },
                    composerText,
                    setMessage: (next) => {
                        written.push(next);
                        composerText.set(next);
                    },
                    currentChatDraftIdentityRef: identityRef,
                },
                i18n: { t: (key) => key },
                mentionPaths: { toMentionPath: (value) => value },
                language: { rememberSessionMentions: () => {} },
                referenceDrafts: { handleGuestAttach: () => {} },
                sessionScope: { currentSessionId: identityRef.current.sessionId },
                sendHandlers: { handleSubmitRef: { current: async () => {} } },
            });
            savedHandler = handleSnippetDraftSaved;
            return null;
        }

        await act(async () => root.render(<Harness />));
        const capturedForDraftA = savedHandler;

        // Column switches to Draft B on the same runtime before Quick Create finishes saving.
        await act(async () => {
            identityRef.current = { runtimeKey: 'host:a', directory: '/repo-b', sessionId: 'ses-b' };
            composerText.set('draft B #ship');
            root.render(<Harness />);
        });

        await act(async () => {
            capturedForDraftA('ship');
        });
        expect(written).toEqual([]);
        expect(composerText.get()).toBe('draft B #ship');

        // A callback captured for Draft B still strips the token from Draft B.
        await act(async () => {
            savedHandler('ship');
        });
        expect(written).toEqual(['draft B ']);
    });
});
