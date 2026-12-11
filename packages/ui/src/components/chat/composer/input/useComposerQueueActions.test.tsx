import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { MessageQueueTarget, QueuedMessage } from '@/stores/messageQueueStore';
import { createComposerText } from '../state/composerText';
import type { ComposerSendHandlers } from './composerSendHandlers';
import { useComposerQueueActions } from './useComposerQueueActions';

type Session = { identity: ChatDraftIdentity; target: MessageQueueTarget; text: string };
const sessionA: Session = {
    identity: { runtimeKey: 'runtime', directory: '/repo', sessionId: 'ses_a' },
    target: { runtimeKey: 'runtime', directory: '/repo', sessionId: 'ses_a' },
    text: 'question in A',
};
const sessionB: Session = {
    identity: { runtimeKey: 'runtime', directory: '/repo', sessionId: 'ses_b' },
    target: { runtimeKey: 'runtime', directory: '/repo', sessionId: 'ses_b' },
    text: 'unsent draft in B',
};

const queued: Array<{ sessionId: string; content: string }> = [];
let releaseFileReads: () => void = () => {};
let fileReadsPending = false;
let fileReadWaits = 0;
let queueActions: ReturnType<typeof useComposerQueueActions>;
let composerMessage = '';
let takenForEdit: QueuedMessage | null = null;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;

const sendHandlers: ComposerSendHandlers = {
    handleSubmitRef: { current: async () => {} },
    handleQueueMessageRef: { current: async () => {} },
};

// Waits like the composer does while picked files are still being read; one shared
// composer serves every session, as ChatInput does across a session switch.
const waitForPendingAttachments = async (): Promise<boolean> => {
    fileReadWaits += 1;
    if (!fileReadsPending) return false;
    await new Promise<void>((resolve) => { releaseFileReads = resolve; });
    fileReadsPending = false;
    return true;
};

function Probe({ session }: { session: Session }) {
    const composerText = React.useMemo(() => createComposerText(''), []);
    queueActions = useComposerQueueActions({
        inlineContext: {
            isMobileCommentOpen: () => false, hasDrafts: false, attachmentsToSend: () => [],
            inlineDraftTarget: null, consumeDrafts: () => [],
        },
        attachmentWork: { waitForPendingAttachments },
        largePasteState: { largeTextPasteOffer: null },
        i18n: { t: (key) => key },
        draftText: { setMessage: (next: string) => { composerMessage = next; }, confirmedMentionsRef: { current: new Set() }, composerText },
        editorState: { composerRef: { current: null } },
        sendHandlers,
        sendAvailability: { getCurrentInputSnapshot: () => ({ message: session.text, hasContent: true }) },
        sessionScope: {
            currentSessionId: session.identity.sessionId, inputMode: 'normal',
            sendHeldByMissingFolderRef: { current: () => false }, consumePendingSyntheticParts: () => null,
            projectActionsRef: { current: null }, clearAttachedFiles: () => {}, chatDraftIdentity: session.identity,
        },
        queueState: {
            messageQueueTarget: session.target, queueActionScope: { current: null },
            addToQueue: async (target, message) => {
                queued.push({ sessionId: target.sessionId, content: message.content });
            },
            popQueuedToInput: async () => takenForEdit,
        },
        language: {
            guestCommands: [], readSessionMentionsBeforeSend: async () => true, linkedReferences: [],
            availableSkills: [], referenceLinksIn: () => [], sessionMentionsIn: () => [], rememberSessionMentions: () => {},
        },
        selection: { currentProviderId: '', currentModelId: '', mailboxTarget: null, currentAgentName: undefined, currentVariant: undefined },
        mentionAttachments: {
            sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
            prepareReadOnSendMentions: async () => ({ status: 'ready', prepared: new Map() }),
            mentionableAgents: () => [],
            extractInlineFileMentions: (text) => ({ sanitizedText: text, attachments: [] }),
        },
        referenceDrafts: { setLinkedReferencesFor: () => {}, updateLinkedReferencesFor: () => {}, updateLinkedReferences: () => {} },
        preferences: { isMobile: false },
    });
    sendHandlers.handleQueueMessageRef.current = queueActions.handleQueueMessage;
    return null;
}

const render = (session: Session) => act(() => { root.render(<Probe session={session} />); });
const finishFileReads = () => act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    releaseFileReads();
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
});

beforeEach(() => {
    dom = installHookTestDom();
    root = createRoot(dom.container);
    queued.length = 0;
    composerMessage = '';
    takenForEdit = null;
    fileReadsPending = false;
    fileReadWaits = 0;
    render(sessionA);
});

afterEach(() => {
    act(() => { root.unmount(); });
    dom.restore();
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
});

describe('queueing while picked files are still read', () => {
    test('an outage neither waits for an attachment nor admits a queued message', async () => {
        useConnectionRecoveryStore.setState({ actionsUnavailable: true });
        await queueActions.handleQueueMessage();
        expect(fileReadWaits).toBe(0);
        expect(queued).toEqual([]);
        useConnectionRecoveryStore.setState({ actionsUnavailable: false });
        expect(queued).toEqual([]);
        await queueActions.handleQueueMessage();
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A' }]);
    });
    test('queues the message in its own session once the files are read', async () => {
        fileReadsPending = true;
        void queueActions.handleQueueMessage();
        await finishFileReads();
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A' }]);
    });

    test('queues nothing when another session is opened before the files are read', async () => {
        fileReadsPending = true;
        void queueActions.handleQueueMessage();
        render(sessionB);
        await finishFileReads();
        expect(queued).toEqual([]);
    });
});

describe('editing a queued message', () => {
    const editQueued = async (content: string) => {
        takenForEdit = { id: 'msg_1', content, text: content, createdAt: 0 };
        await act(async () => {
            queueActions.handleQueuedMessageEdit('msg_1');
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });
    };

    test('keeps the draft in the composer and puts the queued text after it', async () => {
        await editQueued('queued follow-up');
        expect(composerMessage).toBe('question in A\n\nqueued follow-up');
    });

    test('fills an empty composer with the queued text', async () => {
        render({ ...sessionA, text: '  \n' });
        await editQueued('queued follow-up');
        expect(composerMessage).toBe('queued follow-up');
    });
});
