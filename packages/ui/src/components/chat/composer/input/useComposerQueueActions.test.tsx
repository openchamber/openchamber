import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { getChatDraftIdentityKey, readChatDraft, writeChatDraft, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import * as metadata from '@/lib/video/metadata';
import { useHeldQueuedSendRestore } from '@/hooks/useHeldQueuedSendRestore';
import { useQueueActionScope } from '@/hooks/useQueueActionScope';
import { useHeldQueuedSendStore } from '@/stores/useHeldQueuedSendStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { heldVideoFixture } from './videoSubmission.test-utils';
import { createComposerText } from '../state/composerText';
import type { MessageQueueTarget, QueuedMessage } from '@/stores/messageQueueStore';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { setPanelCommentSaver } from '@/lib/contextWindow/panelCommentEdits';
import { registerCommentEditor } from '@/components/comments/openCommentEdits';
import type { ComposerSendHandlers } from './composerSendHandlers';
import { useComposerQueueActions } from './useComposerQueueActions';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { offerComposerVideo, useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import type { ComposerReference } from '../composerReferences';

type Session = { identity: ChatDraftIdentity; target: MessageQueueTarget; text: string; inputMode?: 'normal' | 'shell'; commented?: boolean; references?: ComposerReference[]; reveal?: React.Dispatch<React.SetStateAction<string | null>> };
const originalSession = useSessionUIStore.getState();
const sessionA: Session = {
    identity: { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_a' },
    target: { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_a' },
    text: 'question in A',
};
const sessionB: Session = {
    identity: { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_b' },
    target: { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_b' },
    text: 'unsent draft in B',
};

const queued: Array<{ sessionId: string; content: string }> = [];
const queuedInputs: unknown[] = [];
const queuedContext: unknown[] = [];
let releaseFileReads: () => void = () => {};
let fileReadsPending = false;
let fileReadWaits = 0;
let queueActions: ReturnType<typeof useComposerQueueActions>;
let composerMessage = '';
let liveText = createComposerText('');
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
    const composerText = React.useMemo(() => createComposerText(session.text), [session.text]);
    liveText = composerText;
    useHeldQueuedSendRestore(getChatDraftIdentityKey(session.identity), null);
    useComposerVideoOffer(composerRef, videoDraftKey(session.identity, null));
    React.useEffect(() => { shownDraft.current = session.identity; }, [session.identity]);
    queueActions = useComposerQueueActions({
        inlineContext: {
            isMobileCommentOpen: () => false, hasDrafts: session.commented ?? false,
            attachmentsToSend: (text) => attachmentsCitedIn(text, useInputStore.getState().getAttachedFiles(session.identity)),
            inlineDraftTarget: { directory: session.identity.directory, sessionKey: session.target.sessionId },
            consumeDrafts: useInlineCommentDraftStore.getState().consumeDrafts,
        },
        attachmentWork: { waitForPendingAttachments },
        largePasteState: { largeTextPasteOffer: null },
        i18n: { t: (key) => key },
        draftText: { composerText, setMessage: (next: string) => { composerMessage = next; }, currentChatDraftIdentityRef: shownDraft },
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
        sendAvailability: { getCurrentInputSnapshot: () => ({ message: composerText.get(), hasContent: true }) },
        sessionScope: {
            currentSessionId: session.identity.sessionId, inputMode: session.inputMode ?? 'normal',
            sendHeldByMissingFolderRef: { current: () => false },
            consumePendingSyntheticParts: (target, only) => useInputStore.getState().consumePendingSyntheticParts(target, only),
            projectActionsRef: { current: null }, clearAttachedFiles: useInputStore.getState().clearAttachedFiles, chatDraftIdentity: session.identity,
        },
        queueState: {
            messageQueueTarget: session.target, queueActionScope: useQueueActionScope(getChatDraftIdentityKey(session.identity)),
            addToQueue: async (target, message) => {
                await queueWrite;
                if (queueFailure) throw queueFailure;
                queued.push({ sessionId: target.sessionId, content: message.content });
                queuedInputs.push(message);
                queuedContext.push(...(message.context ?? []));
            },
            popQueuedToInput: async () => {
                await takeForEdit;
                return takenForEdit;
            },
        },
        language: {
            guestCommands: [{ guestId: 'demo', guestName: 'Demo', command: { name: 'task' } }],
            readSessionMentionsBeforeSend: async () => true, linkedReferences: session.references ?? [],
            setOpenSharedPageKey: session.reveal ?? (() => {}),
            availableSkills: [], referenceLinksIn: () => [], sessionMentionsIn: () => [], rememberSessionMentions: () => {},
        },
        selection: { currentProviderId: 'provider', currentModelId: 'model', currentModelMetadata: undefined, mailboxTarget: null, currentAgentName: undefined, currentVariant: 'high' },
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
    useSessionUIStore.setState({ currentSessionId: sessionA.target.sessionId, currentSessionDirectory: sessionA.identity.directory });
    useHeldQueuedSendStore.setState({ held: {} });
    fileReadsPending = false;
    releaseFileReads = () => {};
    fileReadWaits = 0;
    render(sessionA);
});

test('Queue cannot upload a clip when the session folder disappears', async () => {
    const f = heldVideoFixture(getChatDraftIdentityKey(sessionA.identity));
    try {
        render({ ...sessionA, text: 'Watch [clip.mp4]' });
        useSessionUIStore.setState({ currentSessionDirectory: null });
        await act(async () => { await queueActions.handleQueueMessage(); });
        expect(f.write).not.toHaveBeenCalled();
        expect(queuedInputs).toHaveLength(0);
        expect(useInputStore.getState().attachedFiles[0].file).toBe(f.clips[0].file);
    } finally { f.restore(); }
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
    useSessionUIStore.setState(originalSession, true);
    dom.restore();
    useConnectionRecoveryStore.setState({ actionsUnavailable: false });
});

describe('queueing while picked files are still read', () => {
    test('a mode switch during upload never queues a shell fallback, and a deliberate retry reuses the saved clip', async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey(sessionA.identity));
        const probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4 });
        const session = { ...sessionA, text: 'watch [clip.mp4]' };
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        try {
            fixture.write.mockImplementationOnce(async () => { await gate; return [{ filename: 'clip.mp4', path: '/saved/clip.mp4' }]; });
            render(session);
            composerMessage = session.text;
            let pending!: Promise<void>;
            await act(async () => { pending = queueActions.handleQueueMessage(); });
            expect(fixture.write).toHaveBeenCalledTimes(1);
            render({ ...session, inputMode: 'shell' });
            await act(async () => { release(); await pending; });
            expect(queued).toEqual([]);
            expect(composerMessage).toBe(session.text);
            expect(useInputStore.getState().attachedFiles[0].agentPath).toBe('/saved/clip.mp4');
            render(session);
            await act(async () => { await queueActions.handleQueueMessage(); });
            expect(queuedInputs).toHaveLength(1);
            expect(queuedInputs[0]).toMatchObject({ content: session.text, attachments: [{ agentPath: '/saved/clip.mp4' }] });
            expect(fixture.write).toHaveBeenCalledTimes(1);
        } finally { probe.mockRestore(); act(() => fixture.restore()); }
    });

    test('a mode switch during a mention read stops Queue even if the prompt mode returns', async () => {
        composerMessage = sessionA.text;
        let release!: () => void;
        mentionRead = new Promise(resolve => { release = resolve; });
        let pending!: Promise<void>;
        await act(async () => { pending = queueActions.handleQueueMessage(); });
        render({ ...sessionA, inputMode: 'shell' });
        render(sessionA);
        await act(async () => { release(); await pending; });
        expect(queued).toEqual([]);
        expect(composerMessage).toBe(sessionA.text);
    });

    test('changing modes between queue uploads retains the first result and leaves the next file local', async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey(sessionA.identity), ['one.mp4', 'two.mp4']);
        const probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4 });
        const session = { ...sessionA, text: 'watch [one.mp4] [two.mp4]' };
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        try {
            fixture.write.mockImplementationOnce(async () => { await gate; return [{ filename: 'one.mp4', path: '/saved/one.mp4' }]; });
            render(session);
            let pending!: Promise<void>;
            await act(async () => { pending = queueActions.handleQueueMessage(); });
            render({ ...session, inputMode: 'shell' });
            await act(async () => { release(); await pending; });
            expect(queued).toEqual([]);
            expect(fixture.write).toHaveBeenCalledTimes(1);
            expect(useInputStore.getState().attachedFiles).toMatchObject([{ agentPath: '/saved/one.mp4' }, { saveOnSend: true }]);
            render(session);
            await act(async () => { await queueActions.handleQueueMessage(); });
            expect(fixture.write.mock.calls.map(([, files]) => files[0].filename)).toEqual(['one.mp4', 'two.mp4']);
            expect(queuedInputs).toHaveLength(1);
        } finally { probe.mockRestore(); act(() => fixture.restore()); }
    });

    test('a waiting shell fallback cannot resume as a prompt and upload a local clip', async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey(sessionA.identity));
        const text = 'echo [clip.mp4]';
        try {
            render({ ...sessionA, inputMode: 'shell', text });
            fileReadsPending = true;
            const pending = queueActions.handleQueueMessage();
            await Promise.resolve();
            expect(fileReadWaits).toBe(1);
            render({ ...sessionA, inputMode: 'normal', text });
            await finishFileReads();
            await pending;
            expect(fixture.write).not.toHaveBeenCalled();
            expect(queued).toEqual([]);
            expect(useInputStore.getState().attachedFiles).toEqual(fixture.clips);
        } finally { act(() => fixture.restore()); }
    });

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
        expect(queued).toEqual([{ sessionId: 'ses_a', content: 'question in A' }]);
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

    test('a rejected shell fallback restores local files without preparing them', async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey(sessionA.identity));
        const text = 'echo [clip.mp4] @notes.txt';
        try {
            queueFailure = new Error('queue unavailable');
            render({ ...sessionA, inputMode: 'shell', text });
            await act(async () => { await queueActions.handleQueueMessage(); });
            expect(fixture.write).not.toHaveBeenCalled();
            expect(queuedInputs).toEqual([]);
            expect(restoredDrafts).toEqual([{ sessionId: 'ses_a', text }]);
            expect(useInputStore.getState().getAttachedFiles(sessionA.identity)).toEqual(fixture.clips);
        } finally { act(() => fixture.restore()); }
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

    test('returning from another session cannot queue the replacement draft after intake', async () => {
        fileReadsPending = true;
        const pending = queueActions.handleQueueMessage();
        await Promise.resolve();
        expect(fileReadWaits).toBe(1);
        render(sessionB);
        render({ ...sessionA, text: 'replacement' });
        await finishFileReads();
        await pending;
        expect(queued).toEqual([]);
        expect(liveText.get()).toBe('replacement');
    });

    test('a failed prompt queue write waits until the active shell is closed', async () => {
        let finish!: () => void;
        queueWrite = new Promise(resolve => { finish = resolve; });
        queueFailure = new Error('queue unavailable');
        let pending!: Promise<void>;
        await act(async () => { pending = queueActions.handleQueueMessage(); });
        render({ ...sessionA, inputMode: 'shell', text: 'live shell' });
        await act(async () => { finish(); await pending; });
        expect(restoredDrafts).toEqual([]);
        expect(liveText.get()).toBe('live shell');
        render(sessionB);
        expect(restoredDrafts).toEqual([{ sessionId: sessionA.identity.sessionId, text: sessionA.text }]);
        expect(liveText.get()).toBe(sessionB.text);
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

    test('a queued edit arriving in shell mode cannot append a command', async () => {
        let finish!: () => void;
        takeForEdit = new Promise(resolve => { finish = resolve; });
        takenForEdit = { id: 'msg_1', content: 'edit me', text: 'edit me', createdAt: 0 };
        queueActions.handleQueuedMessageEdit('msg_1');
        render({ ...sessionA, inputMode: 'shell' });
        composerMessage = 'live shell';
        await act(async () => finish());
        expect(composerMessage).toBe('live shell');
        expect(restoredDrafts).toEqual([]);
        render(sessionA);
        expect(restoredDrafts).toEqual([{ sessionId: sessionA.identity.sessionId, text: 'edit me' }]);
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
