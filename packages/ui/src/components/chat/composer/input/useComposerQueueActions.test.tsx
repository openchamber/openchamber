import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { getChatDraftIdentityKey, readChatDraft, writeChatDraft, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { useHeldQueuedSendRestore } from '@/hooks/useHeldQueuedSendRestore';
import { useHeldQueuedSendStore } from '@/stores/useHeldQueuedSendStore';
import { useInputStore } from '@/sync/input-store';
import type { MessageQueueTarget, QueuedMessage, QueuedMessageSendConfig } from '@/stores/messageQueueStore';
import { useSelectionStore } from '@/sync/selection-store';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { setPanelCommentSaver } from '@/lib/contextWindow/panelCommentEdits';
import { registerCommentEditor } from '@/components/comments/openCommentEdits';
import type { ComposerSendHandlers } from './composerSendHandlers';
import { useComposerQueueActions } from './useComposerQueueActions';
import { offerComposerVideo, useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import type { ComposerReference } from '../composerReferences';

type Session = { identity: ChatDraftIdentity; target: MessageQueueTarget; text: string; commented?: boolean; references?: ComposerReference[]; reveal?: React.Dispatch<React.SetStateAction<string | null>> };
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

const queued: Array<{ sessionId: string; content: string; sendConfig?: QueuedMessageSendConfig }> = [];
const queuedInputs: unknown[] = [];
const queuedContext: unknown[] = [];
let poppedItem: QueuedMessage | null = null;
let popDeferred: { resolve: (value: QueuedMessage | null) => void } | null = null;
let currentModel = { providerId: '', modelId: '' };
let releaseFileReads: () => void = () => {};
let fileReadsPending = false;
let fileReadWaits = 0;
let queueActions: ReturnType<typeof useComposerQueueActions>;
let composerMessage = '';
let takenForEdit: QueuedMessage | null = null;
let takeForEdit: Promise<void> = Promise.resolve();
const shownDraft: React.RefObject<ChatDraftIdentity | null> = { current: null };
const composerRef = { current: null };
const restoredDrafts: Array<{ sessionId: string | null | undefined; text: string }> = [];
let mentionRead: Promise<void> = Promise.resolve();
let queueWrite: Promise<void> = Promise.resolve();
let queueFailure: Error | null = null;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;

const sendHandlers: ComposerSendHandlers = {
    preparationsRef: { current: new Map() },
    handleSubmitRef: { current: async () => {} },
    handleQueueMessageRef: { current: async () => {} },
};

// Waits like the composer does while picked files are still being read; one shared
// composer serves every session, as ChatInput does across a session switch.
const waitForPendingAttachments = async (): Promise<boolean> => {
    fileReadWaits += 1;
    if (!fileReadsPending) return false;
    await new Promise<void>((resolve) => {
        const releaseEarlier = releaseFileReads;
        releaseFileReads = () => { releaseEarlier(); resolve(); };
    });
    fileReadsPending = false;
    return true;
};

function Probe({ session }: { session: Session }) {
    useHeldQueuedSendRestore(getChatDraftIdentityKey(session.identity), null);
    useComposerVideoOffer(composerRef, videoDraftKey(session.identity, null));
    React.useEffect(() => { shownDraft.current = session.identity; }, [session.identity]);
    queueActions = useComposerQueueActions({
        inlineContext: {
            isMobileCommentOpen: () => false, hasDrafts: session.commented ?? false, attachmentsToSend: () => [],
            inlineDraftTarget: { directory: session.identity.directory, sessionKey: session.target.sessionId },
            consumeDrafts: useInlineCommentDraftStore.getState().consumeDrafts,
        },
        attachmentWork: { waitForPendingAttachments },
        largePasteState: { largeTextPasteOffer: null },
        i18n: { t: (key) => key },
        draftText: { setMessage: (next: string) => { composerMessage = next; }, currentChatDraftIdentityRef: shownDraft },
        draftHistory: {
            restoreDraft: (target, text) => { restoredDrafts.push({ sessionId: target?.sessionId, text }); },
            clearDraft: (target) => {
                if (!target) return;
                if (shownDraft.current && getChatDraftIdentityKey(shownDraft.current) === getChatDraftIdentityKey(target)) composerMessage = '';
                writeChatDraft(target, '', []);
            },
        },
        editorState: { composerRef },
        sendHandlers,
        sendAvailability: { getCurrentInputSnapshot: () => ({ message: session.text, hasContent: true }) },
        sessionScope: {
            currentSessionId: session.identity.sessionId, inputMode: 'normal',
            sendHeldByMissingFolderRef: { current: () => false },
            consumePendingSyntheticParts: (target, only) => useInputStore.getState().consumePendingSyntheticParts(target, only),
            projectActionsRef: { current: null }, clearAttachedFiles: () => {}, chatDraftIdentity: session.identity,
        },
        queueState: {
            messageQueueTarget: session.target, queueActionScope: { current: null },
            addToQueue: async (target, message) => {
                await queueWrite;
                if (queueFailure) throw queueFailure;
                if (currentModel.providerId) queued.push({ sessionId: target.sessionId, content: message.content, sendConfig: message.sendConfig });
                else queued.push({ sessionId: target.sessionId, content: message.content });
                queuedInputs.push(message);
                queuedContext.push(...(message.context ?? []));
            },
            popQueuedToInput: async () => {
                if (popDeferred) return await new Promise<QueuedMessage | null>((resolve) => { popDeferred!.resolve = resolve; });
                await takeForEdit;
                return takenForEdit ?? poppedItem;
            },
        },
        language: {
            guestCommands: [], readSessionMentionsBeforeSend: async () => true, linkedReferences: session.references ?? [],
            setOpenSharedPageKey: session.reveal ?? (() => {}),
            availableSkills: [], referenceLinksIn: () => [], sessionMentionsIn: () => [], rememberSessionMentions: () => {},
        },
        selection: { currentProviderId: currentModel.providerId || 'provider', currentModelId: currentModel.modelId || 'model', currentModelMetadata: undefined, mailboxTarget: null, currentAgentName: undefined, currentVariant: currentModel.providerId ? undefined : 'high' },
        mentionAttachments: {
            sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
            prepareReadOnSendMentions: async () => {
                await mentionRead;
                return { status: 'ready', prepared: new Map() };
            },
            mentionableAgents: () => [],
            extractInlineFileMentions: (text) => ({ sanitizedText: text, attachments: [] }),
        },
        referenceDrafts: { setLinkedReferencesFor: () => {}, updateLinkedReferencesFor: () => {}, updateLinkedReferences: () => {} },
        preferences: { isMobile: false },
        mobileShell: { mobileShell: { holdSend: () => {} } },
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
    queuedInputs.length = 0;
    queuedContext.length = 0;
    sendHandlers.preparationsRef.current.clear();
    sendHandlers.handleSubmitRef.current = async () => {};
    composerMessage = '';
    takenForEdit = null;
    takeForEdit = Promise.resolve();
    restoredDrafts.length = 0;
    mentionRead = Promise.resolve();
    queueWrite = Promise.resolve();
    queueFailure = null;
    useInputStore.getState().setPendingSyntheticParts(null);
    useHeldQueuedSendStore.setState({ held: {} });
    fileReadsPending = false;
    releaseFileReads = () => {};
    fileReadWaits = 0;
    poppedItem = null;
    popDeferred = null;
    currentModel = { providerId: '', modelId: '' };
    fileReadsPending = false;
    useSelectionStore.setState({ sessionPickedModels: new Map(), sessionPickedAgents: new Map() });
    render(sessionA);
});

test('queueing stops on a pending page, then keeps its position with a marker when ready', async () => {
    const link = 'https://share.test/p/rp_1';
    const text = `explain ${link} please`;
    const page: ComposerReference = {
        kind: 'shared-page', shareKey: 'rp_1', receivedId: null, host: 'share.test', link,
        title: null, opened: false, contextText: '',
    };
    const revealed: React.SetStateAction<string | null>[] = [];
    render({ ...sessionA, text, references: [page], reveal: (key) => revealed.push(key) });
    await act(async () => { await queueActions.handleQueueMessage(); });
    expect(queued).toEqual([]);
    expect(revealed).toEqual(['shared-page:rp_1']);
    render({ ...sessionA, text, references: [{ ...page, receivedId: 'rp_1', opened: true, title: 'Page', contextText: 'prepared page' }] });
    await act(async () => { await queueActions.handleQueueMessage(); });
    expect(/^explain \[Page [a-f0-9]{8}\] please$/.test(queued[0].content)).toBe(true);
    expect(queuedInputs[0]).toMatchObject({ text: queued[0].content });
    expect(queuedContext[0]).toMatchObject({ text: `${queued[0].content.slice(8, -7)}\nprepared page` });
});

test('a queued message carries the text of a comment still open for editing', async () => {
    const target = { directory: '/repo', sessionKey: 'ses_a' };
    const drafts = useInlineCommentDraftStore.getState();
    const draftId = drafts.addDraft(target, { source: 'file', fileLabel: 'a.ts', startLine: 1, endLine: 1, code: 'x', language: '', text: 'old words' });
    if (!draftId) throw new Error('comment was not created');
    const unregister = registerCommentEditor(target, () => drafts.updateDraft(target, draftId, { text: 'new words' }));
    try {
        render({ ...sessionA, commented: true });
        await act(async () => { await queueActions.handleQueueMessage(); });
        expect(queued).toHaveLength(1);
        expect(JSON.stringify(queuedContext)).toContain('new words');
        expect(JSON.stringify(queuedContext)).not.toContain('old words');
    } finally {
        unregister();
    }
});

for (const { name, next, sent } of [
    { name: 'another chat opened meanwhile queues nothing', next: { ...sessionB, commented: true }, sent: [] },
    { name: 'text typed meanwhile in the same chat is queued', next: { ...sessionA, commented: true, text: 'longer question in A' }, sent: [{ sessionId: 'ses_a', content: 'longer question in A' }] },
]) {
    test(`queueing while the panel window saves its comment edits: ${name}`, async () => {
        let asked = 0;
        let answer: () => void = () => {};
        setPanelCommentSaver(() => {
            asked += 1;
            return new Promise((resolve) => { answer = () => resolve(null); });
        });
        try {
            render({ ...sessionA, commented: true });
            const queueing = queueActions.handleQueueMessage();
            await act(async () => { for (let tick = 0; tick < 20; tick += 1) await Promise.resolve(); });
            render(next);
            await act(async () => {
                answer();
                await queueing;
            });
            expect(queued).toEqual(sent);
            expect(asked).toBe(1);
        } finally {
            setPanelCommentSaver(null);
        }
    });
}

afterEach(() => {
    act(() => { root.unmount(); });
    dom.restore();
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
});

describe('queueing while picked files are still read', () => {
    test('a video picked during a file read stops both resumed and fresh Queue actions', async () => {
        fileReadsPending = true;
        const pending = queueActions.handleQueueMessage();
        await Promise.resolve();
        expect(fileReadWaits).toBe(1);
        let offer: ReturnType<typeof offerComposerVideo>;
        act(() => {
            offer = offerComposerVideo(composerRef, {
                draftKey: videoDraftKey(sessionA.identity, null),
                file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
                target: { bytes: 20 * 1024 * 1024, resolution: 720 }, t: (key) => key, attach: async () => {},
            });
        });
        await finishFileReads();
        await pending;
        await queueActions.handleQueueMessage();
        expect(queued).toEqual([]);
        act(() => offer?.cancel());
        await queueActions.handleQueueMessage();
        expect(queued).toEqual([{ sessionId: sessionA.identity.sessionId, content: sessionA.text }]);
    });

    test('queues /compact without capturing a model the composer only displays', async () => {
        await render({ ...sessionA, text: '/compact' });
        await queueActions.handleQueueMessage();
        expect(queuedInputs).toEqual([{
            action: 'compact',
            content: '/compact',
            text: '',
        }]);
        expect(composerMessage).toBe('');
    });

    test('restores /compact when its durable queue write fails', async () => {
        queueFailure = new Error('queue unavailable');
        await render({ ...sessionA, text: '/compact' });
        await queueActions.handleQueueMessage();
        expect(restoredDrafts).toEqual([{ sessionId: 'ses_a', text: '/compact' }]);
    });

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
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A', sendConfig: undefined }]);
    });

    test('a second Enter while the files are read queues the message once', async () => {
        fileReadsPending = true;
        void queueActions.handleQueueMessage();
        void queueActions.handleQueueMessage();
        await finishFileReads();
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A' }]);

        render({ ...sessionA, text: 'next question' });
        await queueActions.handleQueueMessage();
        expect(queued.map(({ content }) => content)).toEqual(['question in A', 'next question']);
    });

    test('another session queues its message while the first still reads files', async () => {
        fileReadsPending = true;
        await act(async () => { void queueActions.handleQueueMessage(); });
        fileReadsPending = false;
        render(sessionB);
        await act(async () => { await queueActions.handleQueueMessage(); });
        await finishFileReads();
        expect(queued).toEqual([{ sessionId: 'ses_b', content: 'unsent draft in B' }]);
    });

    test('a command picked up by the queue is handed to Send with its draft free', async () => {
        const handed: Array<string | null | undefined> = [];
        sendHandlers.handleSubmitRef.current = async (options) => {
            const draft = options?.startedInDraft;
            if (!sendHandlers.preparationsRef.current.has(draft ?? null)) handed.push(draft);
        };
        render({ ...sessionA, text: '/undo' });
        await queueActions.handleQueueMessage();
        expect(handed).toEqual([getChatDraftIdentityKey(sessionA.identity)]);
        expect(queued).toEqual([]);
    });

    test('queues nothing when another session is opened before the files are read', async () => {
        fileReadsPending = true;
        void queueActions.handleQueueMessage();
        render(sessionB);
        await finishFileReads();
        expect(queued).toEqual([]);
    });

    test('queues only the hidden context that was pending when it started, when another session opens during a mention read', async () => {
        let read!: () => void;
        mentionRead = new Promise((resolve) => { read = resolve; });
        useInputStore.getState().setPendingSyntheticParts([{ text: 'notes for A', synthetic: true }]);
        useHeldQueuedSendStore.getState().hold(getChatDraftIdentityKey(sessionB.identity), { goal: null, synthetic: [{ text: 'notes for B', synthetic: true, id: 'msg_0000000000bbRecovered1' }] });
        void queueActions.handleQueueMessage();
        render(sessionB);
        await act(async () => {
            read();
            for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
        });
        expect(queuedContext).toEqual([{ kind: 'synthetic', text: 'notes for A' }]);
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toEqual([{ text: 'notes for B', synthetic: true, id: 'msg_0000000000bbRecovered1' }]);
    });
});

describe('queueing while another session opens during a mention read', () => {
    const queueThenOpenB = async () => {
        let read!: () => void;
        mentionRead = new Promise((resolve) => { read = resolve; });
        writeChatDraft(sessionA.identity, 'question in A', []);
        void queueActions.handleQueueMessage();
        render(sessionB);
        composerMessage = 'unsent draft in B';
        await act(async () => {
            read();
            for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
        });
    };

    test('a queue write that goes through leaves the composer of the session on screen alone', async () => {
        await queueThenOpenB();
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A' }]);
        expect(composerMessage).toBe('unsent draft in B');
        expect(readChatDraft(sessionA.identity).text).toBe('');
    });

    test('a rejected queue write gives the text back to its own draft and leaves the composer on screen alone', async () => {
        queueWrite = Promise.reject(new Error('queue write failed'));
        await queueThenOpenB();
        expect(queued).toEqual([]);
        expect(composerMessage).toBe('unsent draft in B');
        expect(restoredDrafts).toEqual([{ sessionId: 'ses_a', text: 'question in A' }]);
    });
});

describe('editing a queued message', () => {
    const editQueued = async (content: string, context?: QueuedMessage['context']) => {
        takenForEdit = { id: 'msg_1', content, text: content, createdAt: 0, context };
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

    test('gives hidden context back with the id it already went out under', async () => {
        await editQueued('queued follow-up', [{ kind: 'synthetic', text: 'conflict details', id: 'msg_0000000000aaRecovered1' }]);
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toEqual([{ text: 'conflict details', synthetic: true, id: 'msg_0000000000aaRecovered1' }]);
    });

    test('gives the whole message back to its own session when another session opens before it arrives', async () => {
        let arrive!: () => void;
        takeForEdit = new Promise((resolve) => { arrive = resolve; });
        takenForEdit = { id: 'msg_1', content: 'queued follow-up', text: 'queued follow-up', createdAt: 0, context: [{ kind: 'synthetic', text: 'conflict details', id: 'msg_0000000000aaRecovered1' }] };
        act(() => queueActions.handleQueuedMessageEdit('msg_1'));
        render(sessionB);
        await act(async () => {
            arrive();
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });
        expect(composerMessage).toBe('');
        expect(restoredDrafts).toEqual([{ sessionId: sessionA.identity.sessionId, text: 'queued follow-up' }]);
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toBeNull();
        render(sessionA);
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toEqual([{ text: 'conflict details', synthetic: true, id: 'msg_0000000000aaRecovered1' }]);
    });
});

describe('queueing hidden context', () => {
    test('keeps the id a part already went out with, and gives none to a part that never went out', async () => {
        useInputStore.getState().setPendingSyntheticParts([
            { text: 'conflict details', synthetic: true, id: 'msg_0000000000aaRecovered1' },
            { text: 'conflict payload', synthetic: true },
        ]);
        await queueActions.handleQueueMessage();
        expect(queuedContext).toEqual([
            { kind: 'synthetic', text: 'conflict details', id: 'msg_0000000000aaRecovered1' },
            { kind: 'synthetic', text: 'conflict payload' },
        ]);
    });
});

describe('a queue write that fails', () => {
    test('keeps the hidden context it took with the draft it was queued from', async () => {
        let fail!: (error: Error) => void;
        queueWrite = new Promise((_, reject) => { fail = reject; });
        useInputStore.getState().setPendingSyntheticParts([{ text: 'conflict details', synthetic: true }]);
        const queueing = queueActions.handleQueueMessage();
        await act(async () => { for (let tick = 0; tick < 20; tick += 1) await Promise.resolve(); });
        render(sessionB);
        await act(async () => { fail(new Error('queue unavailable')); await queueing; });
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toBeNull();
        render(sessionA);
        expect(useInputStore.getState().getPendingSyntheticParts(null)?.map(({ text }) => text)).toEqual(['conflict details']);
        render(sessionB);
        expect(useInputStore.getState().getPendingSyntheticParts(null)).toBeNull();
        render(sessionA);
        expect(useInputStore.getState().getPendingSyntheticParts(null)?.map(({ text }) => text)).toEqual(['conflict details']);
    });
});

describe('queued model pick lifecycle', () => {
    test('enqueuing two messages after picking a model keeps the pick and omits keepSessionModel on both', async () => {
        currentModel = { providerId: 'openai', modelId: 'gpt-next' };
        useSelectionStore.getState().pickSessionModel(sessionA.target.sessionId, 'openai', 'gpt-next');
        render(sessionA);

        await act(async () => {
            await queueActions.handleQueueMessage();
            await queueActions.handleQueueMessage();
        });

        expect(queued).toHaveLength(2);
        expect(queued[0]?.sendConfig?.keepSessionModel).toBeUndefined();
        expect(queued[1]?.sendConfig?.keepSessionModel).toBeUndefined();
        expect(useSelectionStore.getState().getSessionModelPick(sessionA.target.sessionId)).toEqual({
            providerId: 'openai',
            modelId: 'gpt-next',
        });
    });

    test('editing a queued message restores its model pick when the composer shows that model', async () => {
        currentModel = { providerId: 'openai', modelId: 'gpt-next' };
        render(sessionA);
        poppedItem = {
            id: 'q1',
            content: 'edited prompt',
            text: 'edited prompt',
            createdAt: 1,
            sendConfig: { providerID: 'openai', modelID: 'gpt-next' },
        };

        await act(async () => {
            queueActions.handleQueuedMessageEdit('q1');
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });

        expect(useSelectionStore.getState().getSessionModelPick(sessionA.target.sessionId)).toEqual({
            providerId: 'openai',
            modelId: 'gpt-next',
        });

        await act(async () => {
            await queueActions.handleQueueMessage();
        });
        expect(queued[0]?.sendConfig?.keepSessionModel).toBeUndefined();
    });

    test('editing a queued message does not overwrite a different newer model pick in the composer', async () => {
        currentModel = { providerId: 'anthropic', modelId: 'claude-newer' };
        useSelectionStore.getState().pickSessionModel(sessionA.target.sessionId, 'anthropic', 'claude-newer');
        render(sessionA);
        poppedItem = {
            id: 'q1',
            content: 'edited prompt',
            text: 'edited prompt',
            createdAt: 1,
            sendConfig: { providerID: 'openai', modelID: 'gpt-older' },
        };

        await act(async () => {
            queueActions.handleQueuedMessageEdit('q1');
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });

        expect(useSelectionStore.getState().getSessionModelPick(sessionA.target.sessionId)).toEqual({
            providerId: 'anthropic',
            modelId: 'claude-newer',
        });
    });

    test('editing a queued message does not clobber a model picked while the queue request is in flight', async () => {
        currentModel = { providerId: 'openai', modelId: 'gpt-older' };
        render(sessionA);
        popDeferred = { resolve: () => {} };

        act(() => {
            queueActions.handleQueuedMessageEdit('q1');
        });

        currentModel = { providerId: 'anthropic', modelId: 'claude-newer' };
        useSelectionStore.getState().pickSessionModel(sessionA.target.sessionId, 'anthropic', 'claude-newer');
        render(sessionA);

        await act(async () => {
            popDeferred!.resolve({
                id: 'q1',
                content: 'edited prompt',
                text: 'edited prompt',
                createdAt: 1,
                sendConfig: { providerID: 'openai', modelID: 'gpt-older' },
            });
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });

        expect(useSelectionStore.getState().getSessionModelPick(sessionA.target.sessionId)).toEqual({
            providerId: 'anthropic',
            modelId: 'claude-newer',
        });
    });

    test('editing a queued message does not restore a pick after switching to another session mid-flight', async () => {
        currentModel = { providerId: 'openai', modelId: 'gpt-next' };
        render(sessionA);
        popDeferred = { resolve: () => {} };

        act(() => {
            queueActions.handleQueuedMessageEdit('q1');
        });

        render(sessionB);

        await act(async () => {
            popDeferred!.resolve({
                id: 'q1',
                content: 'edited prompt',
                text: 'edited prompt',
                createdAt: 1,
                sendConfig: { providerID: 'openai', modelID: 'gpt-next' },
            });
            for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
        });

        expect(useSelectionStore.getState().getSessionModelPick(sessionA.target.sessionId)).toBeNull();
    });
});
