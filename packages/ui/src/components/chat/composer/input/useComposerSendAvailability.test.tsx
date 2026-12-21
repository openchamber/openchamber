import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { createComposerText } from '../state/composerText';
import { useComposerInlineContext } from './useComposerInlineContext';
import { useComposerSendAvailability } from './useComposerSendAvailability';

const DIR = '/repo';
const SESSION_ID = 'ses_1';

const makeAttachment = (filename = 'notes.png'): AttachedFile => ({
    id: `att-${filename}`,
    file: new File(['x'], filename, { type: 'image/png' }),
    dataUrl: 'data:image/png;base64,eA==',
    mimeType: 'image/png',
    filename,
    size: 1,
    source: 'local',
});

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let availability: ReturnType<typeof useComposerSendAvailability>;

type ProbeProps = {
    text: string;
    attachedFiles?: AttachedFile[];
    sessionPhase?: 'idle' | 'busy' | 'retry';
};

function Probe({ text, attachedFiles = [], sessionPhase = 'busy' }: ProbeProps) {
    const composerText = React.useMemo(() => createComposerText(text), [text]);
    const runtimeKey = getRuntimeKey();
    const identity = React.useMemo(
        () => ({ runtimeKey, directory: DIR, sessionId: SESSION_ID }),
        [runtimeKey],
    );
    const sessionScope = {
        isBtwActive: false,
        btwComposerSessionId: null,
        currentSessionId: SESSION_ID,
        newSessionDraftOpen: false,
        currentSessionDirectoryForSync: DIR,
        currentDirectory: DIR,
        snippetDirectory: DIR,
        attachedFiles,
        activeRuntimeKey: runtimeKey,
        chatDraftIdentity: identity,
        btwPanel: {
            btwSessionId: null,
            btwDirectory: null,
            boundaryMessageID: null,
            pending: false,
            creating: false,
            collapsed: true,
            parentPromoted: false,
        },
    };
    const inlineContext = useComposerInlineContext({
        sessionScope,
        column: { columnPinned: false },
        preferences: { isMobile: false },
    });
    availability = useComposerSendAvailability({
        draftText: {
            hasText: text.trim().length > 0,
            composerText,
        },
        editorState: { composerRef: { current: null } },
        sessionScope,
        inlineContext,
        queueState: { queuedMessages: [] },
        sessionLifecycle: { sessionPhase },
    });
    return null;
}

const render = async (props: ProbeProps) => {
    await act(async () => {
        root.render(<Probe {...props} />);
    });
};

describe('useComposerSendAvailability', () => {
    beforeEach(() => {
        dom = installHookTestDom();
        root = createRoot(dom.container);
        useInlineCommentDraftStore.setState({ drafts: {} });
        useInputStore.setState({ attachedFiles: [], attachmentDraftKey: null, attachmentDrafts: new Map() });
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        useInlineCommentDraftStore.setState({ drafts: {} });
        useInputStore.setState({ attachedFiles: [], attachmentDraftKey: null, attachmentDrafts: new Map() });
        dom.restore();
    });

    test('an uncited attachment in an empty composer does not mark the composer as having content', async () => {
        await render({
            text: '',
            attachedFiles: [makeAttachment('screenshot.png')],
            sessionPhase: 'busy',
        });

        expect(availability.canAbort).toBe(true);
        expect(availability.hasContent).toBe(false);
        expect(availability.canSend).toBe(false);
        expect(availability.getCurrentInputSnapshot()).toEqual({
            message: '',
            hasContent: false,
        });
    });

    test('whitespace-only text with an uncited attachment still reports empty composer', async () => {
        await render({
            text: '   \n\t  ',
            attachedFiles: [makeAttachment('screenshot.png')],
            sessionPhase: 'idle',
        });

        expect(availability.hasContent).toBe(false);
        expect(availability.canSend).toBe(false);
        expect(availability.getCurrentInputSnapshot().hasContent).toBe(false);
    });

    test('cited attachment text or an inline comment draft marks the composer as having content', async () => {
        await render({
            text: '[screenshot.png]',
            attachedFiles: [makeAttachment('screenshot.png')],
            sessionPhase: 'busy',
        });

        expect(availability.hasContent).toBe(true);
        expect(availability.canSend).toBe(true);
        expect(availability.getCurrentInputSnapshot()).toEqual({
            message: '[screenshot.png]',
            hasContent: true,
        });

        await act(async () => {
            useInlineCommentDraftStore.getState().addDraft(
                { directory: DIR, sessionKey: SESSION_ID },
                {
                    source: 'preview-annotation',
                    fileLabel: 'page',
                    language: 'text',
                    startLine: 1,
                    endLine: 1,
                    code: 'annotation',
                    text: '',
                    screenshot: 'annotation.png',
                },
            );
            root.render(<Probe text="" attachedFiles={[makeAttachment('annotation.png')]} sessionPhase="busy" />);
        });

        expect(availability.hasContent).toBe(true);
        expect(availability.canSend).toBe(true);
        expect(availability.getCurrentInputSnapshot().hasContent).toBe(true);
    });
});