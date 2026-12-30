import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Action } from 'sonner';

import { OpenCode } from '@opencode/client';
import { runNextTask } from '@/lib/timing/runNextTask';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { I18nProvider } from '@/lib/i18n';
import { getChatDraftIdentityKey, workDraftComposerKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { opencodeClient } from '@/lib/opencode/client';
import type { PermissionRequest, Session } from '@/lib/opencode/model';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { GuestCommandEntry } from '@/lib/guests/commands';
import { registerGuestResolver, type GuestResolveOutcome } from '@/lib/guests/resolve';
import { UNCONFIRMED_SEND_KEY_PREFIX } from '@/lib/unconfirmedSends';
import type { QueuedMessage } from '@/stores/messageQueueStore';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useConfigStore } from '@/stores/useConfigStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { getSafeSessionStorage, getSafeStorage, listStorageKeys } from '@/stores/utils/safeStorage';
import { useInputStore } from '@/sync/input-store';
import { toast } from '@/components/ui';
import type { SpaceTarget } from '@/lib/spaces/space-model-offer';
import type { SpaceEntry } from '@/lib/spaces/spaces-api';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { ChildStoreManager } from '@/sync/child-store';
import { setActionRefs } from '@/sync/session-actions';
import { setSyncRefs } from '@/sync/sync-refs';
import type { ComposerReference } from '../composerReferences';
import { sharedPageChipFor } from '../../sharePages/received/addReceivedPageToChat';
import { createComposerText } from '../state/composerText';
import { getInlineCommentDraftKey, useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { setPanelCommentSaver } from '@/lib/contextWindow/panelCommentEdits';
import { fileCommentKey, fileCommentStore } from '@/lib/unfinishedComments';
import { useParallelComposer } from '../parallel/useParallelComposer';
import { beginPreparation, type ComposerSendHandlers } from './composerSendHandlers';
import { NEW_CHAT_DRAFT_DIRECTORY } from './composerDraftIdentity';
import { offerComposerVideo, useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { useComposerSubmission } from './useComposerSubmission';

const DIR = '/repo';
const PARENT_ID = 'ses_parent';
const OTHER_ID = 'ses_other';
const WORKER_ID = 'ses_worker';
const SUBAGENT_ID = 'ses_subagent';
const SPACE_ID = 'a1b2c3d4e5f6';
const GUEST_COMMANDS: GuestCommandEntry[] = [{ guestId: 'fixture-guest', guestName: 'Fixture guest', command: { name: 'lookup' } }];
let liveText = createComposerText('');
const composerRef = { current: null };

const makeSession = (id: string, extra?: Partial<Session>): Session => ({
    id,
    projectID: 'proj_1',
    directory: DIR,
    title: id,
    time: { created: 1, updated: 1 },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    ...extra,
});

const makePermission = (id: string, sessionID: string): PermissionRequest => ({
    id,
    sessionID,
    action: 'read',
    resources: ['notes.secret'],
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
};

const isToastAction = (value: Action | React.ReactNode | undefined): value is Action => (
    Boolean(value && value instanceof Object && 'label' in value && 'onClick' in value)
);

const unconfirmedFor = (text: string): string[] => [...new Set([getSafeStorage(), getSafeSessionStorage()].flatMap((storage) => (
    listStorageKeys(storage).filter((key) => key.startsWith(UNCONFIRMED_SEND_KEY_PREFIX) && JSON.parse(storage.getItem(key) ?? 'null')?.text === text)
)))];

type SentCall = {
    content: string;
    delivery?: 'steer';
    sessionId?: string;
    files?: string[];
    context?: string;
    draftId?: number;
    draftTarget?: 'chat' | 'project';
};

let submission: ReturnType<typeof useComposerSubmission>;
let parallelComposer: ReturnType<typeof useParallelComposer>;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let childStores: ChildStoreManager;
let replySpy: ReturnType<typeof spyOn>;
const sentCalls: SentCall[] = [];
let deliveryGate: Promise<void> | null = null;
let sendFailure: Error | null = null;
const shownDraft: React.RefObject<ChatDraftIdentity | null> = { current: null };
const awayDrafts: Array<{ sessionId: string | null | undefined; text: string }> = [];
const takenRows = new Set<string>();
const queuedDrafts: Array<string | null | undefined> = [];
const restoredQueuedCalls: Array<{ count: number; runtimeKey: string }> = [];
const replyCalls: Array<{ sessionID: string; requestID: string; reply: string }> = [];

const sendHandlers: ComposerSendHandlers = {
    preparationsRef: { current: new Map() },
    handleSubmitRef: { current: async () => {} },
    handleQueueMessageRef: { current: async () => {} },
};

type ProbeProps = {
    references?: ComposerReference[];
    reveal?: React.Dispatch<React.SetStateAction<string | null>>;
    text: string;
    sessionPhase: 'idle' | 'busy' | 'retry';
    queuedMessages?: QueuedMessage[];
    waitForPendingAttachments?: () => Promise<boolean>;
    readOnSend?: () => Promise<void>;
    readFailure?: string;
    sessionId?: string | null;
    directory?: string;
    filesToSend?: string[];
    attachedFiles?: AttachedFile[];
    onClearAttachedFiles?: (owner: ChatDraftIdentity | null) => void;
    uploadTarget?: 'btw' | 'parallel';
    spaceTarget?: SpaceTarget | null;
    commentTarget?: InlineCommentDraftTarget | null;
    draftTarget?: 'chat' | 'project';
    draftId?: number;
    guestCommands?: GuestCommandEntry[];
    onRestoreDraft?: (owner: ChatDraftIdentity | null, text: string) => void;
    onReferences?: (owner: ChatDraftIdentity | null, references: ComposerReference[]) => void;
};

function Probe({
    references = [],
    reveal,
    text,
    sessionPhase,
    queuedMessages = [],
    waitForPendingAttachments,
    readOnSend,
    readFailure,
    sessionId = PARENT_ID,
    directory = DIR,
    filesToSend = [],
    attachedFiles = [],
    onClearAttachedFiles,
    uploadTarget,
    spaceTarget = null,
    commentTarget = null,
    draftTarget,
    draftId = 7,
    guestCommands = [],
    onRestoreDraft,
    onReferences,
}: ProbeProps) {
    const composerText = React.useMemo(() => createComposerText(text), [text]);
    liveText = composerText;
    const parallel = useParallelComposer({
        enabled: uploadTarget === 'parallel',
        draftOpen: uploadTarget === 'parallel',
        draftProjectId: null,
        text: composerText,
        setMessage: () => {},
    });
    parallelComposer = parallel;
    const runtimeKey = getRuntimeKey();
    const draftOpen = draftTarget !== undefined;
    const identity = React.useMemo(
        () => ({
            runtimeKey,
            directory: draftTarget === 'chat' ? NEW_CHAT_DRAFT_DIRECTORY : directory,
            sessionId: sessionId ?? (draftTarget === 'project' ? workDraftComposerKey('work-1') : null),
        }),
        [directory, draftTarget, runtimeKey, sessionId],
    );
    const target = React.useMemo(
        () => (sessionId ? { runtimeKey, directory, sessionId } : null),
        [directory, runtimeKey, sessionId],
    );

    React.useLayoutEffect(() => { shownDraft.current = identity; }, [identity]);
    useComposerVideoOffer(composerRef, videoDraftKey(identity, null));
    submission = useComposerSubmission({
        i18n: { t: (key) => key },
        attachmentWork: { waitForPendingAttachments: waitForPendingAttachments ?? (async () => false) },
        largePasteState: { largeTextPasteOffer: null },
        draftText: {
            confirmedMentionsRef: { current: new Set() },
            setMessage: (value) => liveText.set(value),
            currentChatDraftIdentityRef: shownDraft,
            composerText,
        },
        historySearchState: { setPromptHistorySearch: () => {} },
        editorState: { composerRef },
        column: { openTimelineDialog: () => {} },
        sending: {
            sendMessage: async (content, _providerID, _modelID, _agent, attachments, _agentMention, additionalParts, _variant, _inputMode, options) => {
                const sent: SentCall = {
                    content,
                    delivery: options?.delivery,
                    sessionId: options?.target?.sessionId ?? options?.sessionId,
                };
                if (attachments && attachments.length > 0) {
                    sent.files = attachments.map((file) => file.filename);
                }
                if (commentTarget) sent.context = (additionalParts ?? []).map((part) => part.text).join('\n');
                if (options?.draftSnapshot) {
                    sent.draftId = options.draftSnapshot.draftId;
                    sent.draftTarget = options.draftSnapshot.target;
                }
                sentCalls.push(sent);
                if (deliveryGate) await deliveryGate;
                if (sendFailure) throw sendFailure;
            },
        },
        inlineContext: {
            isMobileCommentOpen: () => false,
            hasDrafts: commentTarget !== null,
            attachmentsToSend: () => uploadTarget ? useInputStore.getState().attachedFiles : filesToSend.map((filename) => ({
                id: filename,
                filename,
                dataUrl: 'data:image/png;base64,aW1hZ2U=',
                mimeType: 'image/png',
                size: 5,
                source: 'local' as const,
                file: new File(['image'], filename, { type: 'image/png' }),
            })),
            inlineDraftTarget: commentTarget,
            consumeDrafts: useInlineCommentDraftStore.getState().consumeDrafts,
        },
        sendHandlers,
        sendAvailability: {
            pendingFirstSend: null,
            composerQueuedMessages: queuedMessages,
            getCurrentInputSnapshot: () => ({ message: liveText.get(), hasContent: liveText.get().trim().length > 0 }),
            hasQueuedMessages: queuedMessages.length > 0,
        },
        sessionScope: {
            isBtwActive: uploadTarget === 'btw',
            currentSessionId: sessionId,
            btwPanel: {
                btwSessionId: null,
                btwDirectory: null,
                boundaryMessageID: null,
                pending: false,
                creating: false,
                collapsed: true,
                parentPromoted: false,
            },
            newSessionDraftOpen: draftOpen,
            newSessionDraft: {
                draftId,
                open: draftOpen,
                directoryOverride: draftTarget === 'project' ? directory : null,
                parentID: null,
                target: draftTarget ?? 'project',
                ...(draftOpen && { workDraftId: 'work-1' }),
            },
            btwDirectory: null,
            currentSessionDirectoryForSync: DIR,
            currentDirectory: DIR,
            snippetDirectory: directory,
            attachedFiles,
            inputMode: 'normal',
            btwSessionId: null,
            activeRuntimeKey: runtimeKey,
            chatDraftIdentity: identity,
            immediateBtwSubmitRef: { current: null },
            sendHeldByMissingFolder: () => false,
            setReviewDialogOpen: () => {},
            consumePendingSyntheticParts: () => null,
            isPromotedBtwSession: false,
            projectActionsRef: { current: null },
            clearAttachedFiles: (owner) => { onClearAttachedFiles?.(owner ?? null); },
            btwComposerSessionId: null,
            sessionFolder: { tracked: false, missing: false, confirmed: false, recheck: () => {}, markMissing: () => {}, clearSendMark: () => {} },
            spaceTarget,
        },
        parallelRun: { parallel },
        sessionLifecycle: { sessionPhase, autoReviewRunning: false },
        queueState: {
            messageQueueTarget: target,
            takeForSend: async (_target, messageId) => {
                const taken = queuedMessages.filter((message) => !takenRows.has(message.id) && (!messageId || message.id === messageId));
                for (const message of taken) takenRows.add(message.id);
                return taken;
            },
        },
        selection: {
            effectiveBtwSelection: { model: uploadTarget === 'btw' ? { providerId: 'google', modelId: 'viewer' } : null, agent: undefined, variant: undefined },
            currentProviderId: 'prov',
            currentModelId: 'mod',
            currentModelMetadata: undefined,
            btwModelMetadata: uploadTarget === 'btw' ? useConfigStore.getState().getModelMetadata('google', 'viewer') : undefined,
            currentAgentName: 'build',
            currentVariant: undefined,
            mailboxTarget: null,
        },
        language: {
            readSessionMentionsBeforeSend: async () => true,
            guestCommands,
            availableSkills: [],
            linkedReferences: references,
            setOpenSharedPageKey: reveal ?? (() => {}),
            referenceLinksIn: () => [],
            sessionMentionsIn: () => [],
        },
        preferences: { isMobile: false },
        expansion: { setExpandedInput: () => {} },
        permissionSettings: { pendingBtwPermissionMode: undefined },
        runtime: { runtimeTrackers: undefined },
        draftHistory: {
            handoffDraft: () => {},
            restoreDraft: (owner, text) => { onRestoreDraft?.(owner, text); },
            updateAwayDraft: (owner, update) => { awayDrafts.push({ sessionId: owner.sessionId, text: update('draft in A') }); },
            persistDraftImmediately: () => {},
            clearDraft: (_owner, taken) => {
                if (composerText.get() === taken) composerText.set('');
            },
            messageHistory: {
                isBrowsing: false,
                older: () => null,
                newer: () => null,
                jumpTo: () => null,
                reset: () => {},
            },
            migrateDraft: () => {},
        },
        mobileShell: { mobileShell: { holdSend: () => {} } },
        props: {},
        mentionAttachments: {
            prepareReadOnSendMentions: async () => {
                await readOnSend?.();
                return readFailure ? { status: 'failed', filename: readFailure } : { status: 'ready', prepared: new Map() };
            },
            mentionableAgents: () => [],
            extractInlineFileMentions: (value) => ({ sanitizedText: value, attachments: [] }),
            sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
        },
        referenceDrafts: { updateLinkedReferencesFor: (owner, update) => { if (onReferences) onReferences(owner, update([])); } },
        queueActions: { restoreQueuedToDraft: (messages, key) => { restoredQueuedCalls.push({ count: messages.length, runtimeKey: key }); } },
    });
    sendHandlers.handleSubmitRef.current = submission.handleSubmit;
    return null;
}

const renderProbe = (props: ProbeProps) => act(() => {
    root.render(
        <I18nProvider>
            <Probe {...props} />
        </I18nProvider>,
    );
});

beforeEach(() => {
    dom = installHookTestDom();
    Object.assign(window, { requestAnimationFrame: (run: () => void) => { runNextTask(run); return 0; }, cancelAnimationFrame: () => undefined });
    root = createRoot(dom.container);
    sentCalls.length = 0;
    sendFailure = null;
    takenRows.clear();
    sendHandlers.preparationsRef.current.clear();
    queuedDrafts.length = 0;
    restoredQueuedCalls.length = 0;
    replyCalls.length = 0;

    useConfigStore.setState({ isConnected: true, hasEverConnected: true });
    useAuthSessionStore.setState({ state: 'ok' });
    useConnectionRecoveryStore.setState({ reached: true, actionsUnavailable: false });

    childStores = new ChildStoreManager();
    setActionRefs(childStores, () => DIR);
    setSyncRefs(OpenCode.make({ baseUrl: 'https://sync.test' }), childStores, DIR);

    sendHandlers.handleQueueMessageRef.current = async (draftKey) => {
        if (!sendHandlers.preparationsRef.current.has(draftKey ?? null)) queuedDrafts.push(draftKey);
    };

    replySpy = spyOn(opencodeClient, 'replyToPermission').mockImplementation(async (sessionID, requestID, reply) => {
        replyCalls.push({ sessionID, requestID, reply });
        return true;
    });
});

afterEach(() => {
    act(() => { root.unmount(); });
    replySpy.mockRestore();
    useSpacesStore.getState().resetForRuntimeSwitch();
    dom.restore();
});

test('canceling an earlier upload leaves Send blocked until the new video choice is settled', async () => {
    renderProbe({ text: 'review the recording', sessionPhase: 'idle' });
    const identity = { runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID };
    const finishUpload = beginPreparation(sendHandlers.preparationsRef.current, getChatDraftIdentityKey(identity));
    let offer: ReturnType<typeof offerComposerVideo>;
    act(() => {
        offer = offerComposerVideo(composerRef, {
            draftKey: videoDraftKey(identity, null), file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
            target: { bytes: 20 * 1024 * 1024, resolution: 720 }, t: (key) => key, attach: async () => {},
        });
    });
    finishUpload();
    await act(async () => { await submission.handleSubmit(); });
    expect(sentCalls).toEqual([]);
    expect(liveText.get()).toBe('review the recording');
    act(() => offer?.cancel());
    await act(async () => { await submission.handleSubmit(); });
    expect(sentCalls.map((call) => call.content)).toEqual(['review the recording']);
});

for (const { name, text, presetText, afterWait, kept } of [
    { name: 'dictated text already in the draft is not added again', text: 'foo bar ', presetText: 'foo bar ', afterWait: 'foo bar [a.png] ', kept: 'foo bar [a.png] ' },
    { name: 'dictated text split by a citation is not added again', text: 'foo bar ', presetText: 'foo bar ', afterWait: 'foo [a.png] bar ', kept: 'foo [a.png] bar ' },
    { name: 'a new starter is added even when its words occur in the draft', text: '', presetText: 'fix', afterWait: 'prefix [a.png]', kept: 'prefix [a.png]\n\nfix\n\n' },
]) {
    test(`a send held back by a waiting video: ${name}`, async () => {
        const intake = deferred<boolean>();
        renderProbe({ text, sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const send = submission.handleSubmit({ presetText });
        const identity = { runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID };
        let offer: ReturnType<typeof offerComposerVideo>;
        act(() => {
            offer = offerComposerVideo(composerRef, {
                draftKey: videoDraftKey(identity, null), file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
                target: { bytes: 20 * 1024 * 1024, resolution: 720 }, t: (key) => key, attach: async () => {},
            });
        });
        try {
            liveText.set(afterWait);
            intake.resolve(true);
            await act(async () => { await send; });
            expect(sentCalls).toEqual([]);
            expect(liveText.get()).toBe(kept);
        } finally {
            act(() => offer?.cancel());
        }
    });
}

describe('sending while a saved comment is open for editing', () => {
    const commentTarget = { directory: DIR, sessionKey: PARENT_ID };
    const openEdit = (text: string) => {
        useInlineCommentDraftStore.setState({ drafts: {} });
        fileCommentStore.setState({ fields: {} });
        const draftId = useInlineCommentDraftStore.getState().addDraft(commentTarget, {
            source: 'file', fileLabel: '/repo/src/a.ts', startLine: 2, endLine: 2, code: 'x', language: '', text: 'old words',
        });
        const targetKey = getInlineCommentDraftKey(getRuntimeKey(), DIR, PARENT_ID);
        if (!draftId || !targetKey) throw new Error('comment was not created');
        const place = { runtimeKey: getRuntimeKey(), path: '/repo/src/a.ts', kind: 'line' as const };
        const edit = { selection: { start: 2, end: 2 }, text, editing: { draftId, target: commentTarget, sessionId: commentTarget.sessionKey, savedText: 'old words' } };
        fileCommentStore.setState({ fields: { [fileCommentKey(place)]: { place, edits: { [targetKey]: edit } } } });
    };
    const comments = () => useInlineCommentDraftStore.getState().getDrafts(commentTarget).map((draft) => draft.text);

    test('the message carries the edited text', async () => {
        openEdit('new words');
        renderProbe({ text: 'look', sessionPhase: 'idle', commentTarget });
        await act(async () => { await submission.handleSubmit(); });
        expect(sentCalls).toHaveLength(1);
        expect(sentCalls[0].context).toContain('new words');
        expect(sentCalls[0].context).not.toContain('old words');
        expect(comments()).toEqual([]);
    });

    test('a failed send gives the edited comment back', async () => {
        openEdit('new words');
        sendFailure = new Error('offline');
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            renderProbe({ text: 'look', sessionPhase: 'idle', commentTarget });
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls).toHaveLength(1);
            expect(comments()).toEqual(['new words']);
        } finally {
            error.mockRestore();
        }
    });

    test('an emptied edit stops the send and keeps the message, the comment and the open field', async () => {
        openEdit('  ');
        const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            renderProbe({ text: 'look', sessionPhase: 'idle', commentTarget });
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls).toEqual([]);
            expect(error).toHaveBeenCalledTimes(1);
            expect(liveText.get()).toBe('look');
            expect(comments()).toEqual(['old words']);
            expect(Object.keys(fileCommentStore.getState().fields)).toHaveLength(1);
        } finally {
            error.mockRestore();
        }
    });

    const sendWhilePanelAnswers = async (whileWaiting: () => void, presetText?: string) => {
        openEdit('new words');
        let asked = 0;
        const panel = deferred<null>();
        setPanelCommentSaver(() => {
            asked += 1;
            return panel.promise;
        });
        awayDrafts.length = 0;
        try {
            renderProbe({ text: 'question in A', sessionPhase: 'idle', commentTarget });
            const send = submission.handleSubmit(presetText === undefined ? undefined : { presetText });
            await act(async () => { for (let tick = 0; tick < 20; tick += 1) await Promise.resolve(); });
            expect(asked).toBe(1);
            whileWaiting();
            await act(async () => {
                panel.resolve(null);
                await send;
            });
            return asked;
        } finally {
            setPanelCommentSaver(null);
        }
    };
    const openOtherChat = () => renderProbe({
        text: 'unsent text in B', sessionPhase: 'idle', sessionId: OTHER_ID, commentTarget: { directory: DIR, sessionKey: OTHER_ID },
    });

    test('switching chats while the panel window answers sends nothing and keeps both drafts', async () => {
        await sendWhilePanelAnswers(openOtherChat);
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('unsent text in B');
        expect(comments()).toEqual(['new words']);
    });

    test('a starter picked before the switch returns to the draft of its own chat', async () => {
        await sendWhilePanelAnswers(openOtherChat, 'starter');
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('unsent text in B');
        expect(awayDrafts).toEqual([{ sessionId: PARENT_ID, text: 'draft in A\n\nstarter\n\n' }]);
    });

    test('text typed in the same chat while the panel window answers goes out, and the panel is asked once', async () => {
        const asked = await sendWhilePanelAnswers(() => { liveText.set('question in A, longer'); });
        expect(asked).toBe(1);
        expect(sentCalls.map((call) => call.content)).toEqual(['question in A, longer']);
        expect(sentCalls[0].context).toContain('new words');
    });
});

test('an open page still waiting for its document keeps the message in the composer and reveals the page', async () => {
    const text = 'check https://share.test/p/rp_1';
    const reference = sharedPageChipFor({ receivedId: 'rp_1', host: 'share.test', opened: true, title: 'Review' });
    const revealed: React.SetStateAction<string | null>[] = [];
    renderProbe({ text, sessionPhase: 'idle', references: [reference], reveal: (key) => revealed.push(key) });
    await act(async () => { await submission.handleSubmit(); });
    expect(revealed).toEqual(['shared-page:rp_1']);
    expect(sentCalls).toEqual([]);
    expect(liveText.get()).toBe(text);
});

describe('useComposerSubmission with waiting ownWork worker (#8474)', () => {
    test('direct send on idle parent reaches parent immediately and keeps ownWork worker permission open', async () => {
        const workerPerm = makePermission('perm_worker', WORKER_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(WORKER_ID, {
                    parentID: PARENT_ID,
                    metadata: { openchamber: { kind: 'operator-child', parentID: PARENT_ID } },
                }),
            ],
            permission: { [WORKER_ID]: [workerPerm] },
        });

        renderProbe({ text: 'hello parent', sessionPhase: 'idle' });
        await act(async () => { await submission.handleSubmit(); });

        expect(sentCalls).toEqual([{ content: 'hello parent', delivery: undefined, sessionId: PARENT_ID }]);
        expect(queuedDrafts).toEqual([]);
        expect(replyCalls).toEqual([]);
        expect(store.getState().permission[WORKER_ID]).toEqual([workerPerm]);
    });

    test('steer send on busy parent steers parent and keeps ownWork worker permission open', async () => {
        const workerPerm = makePermission('perm_worker', WORKER_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(WORKER_ID, {
                    parentID: PARENT_ID,
                    metadata: { openchamber: { kind: 'operator-child', parentID: PARENT_ID } },
                }),
            ],
            permission: { [WORKER_ID]: [workerPerm] },
        });

        renderProbe({ text: 'steer parent', sessionPhase: 'busy' });
        await act(async () => { await submission.handleSubmit({ delivery: 'steer' }); });

        expect(sentCalls).toEqual([{ content: 'steer parent', delivery: 'steer', sessionId: PARENT_ID }]);
        expect(queuedDrafts).toEqual([]);
        expect(replyCalls).toEqual([]);
        expect(store.getState().permission[WORKER_ID]).toEqual([workerPerm]);
    });

    test('queued-only send (queue row Send now) reaches parent and keeps ownWork worker permission open', async () => {
        const workerPerm = makePermission('perm_worker', WORKER_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(WORKER_ID, {
                    parentID: PARENT_ID,
                    metadata: { openchamber: { kind: 'operator-child', parentID: PARENT_ID } },
                }),
            ],
            permission: { [WORKER_ID]: [workerPerm] },
        });
        const queuedItem: QueuedMessage = {
            id: 'q_1',
            content: 'queued follow up',
            text: 'queued follow up',
            createdAt: 1,
            sendConfig: { providerID: 'prov', modelID: 'mod', agent: 'build' },
        };

        renderProbe({ text: '', sessionPhase: 'busy', queuedMessages: [queuedItem] });
        await act(async () => {
            await submission.handleSubmit({ queuedOnly: true, queuedMessageId: 'q_1', delivery: 'steer' });
        });

        expect(sentCalls).toEqual([{ content: 'queued follow up', delivery: 'steer', sessionId: PARENT_ID }]);
        expect(queuedDrafts).toEqual([]);
        expect(replyCalls).toEqual([]);
        expect(store.getState().permission[WORKER_ID]).toEqual([workerPerm]);
    });

    test('skip-queue send (Cmd/Ctrl+Enter while busy) reaches parent and keeps ownWork worker permission open', async () => {
        const workerPerm = makePermission('perm_worker', WORKER_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(WORKER_ID, {
                    parentID: PARENT_ID,
                    metadata: { openchamber: { kind: 'operator-child', parentID: PARENT_ID } },
                }),
            ],
            permission: { [WORKER_ID]: [workerPerm] },
        });

        renderProbe({ text: 'skip queue now', sessionPhase: 'busy' });
        await act(async () => { await submission.handleSubmit(); });

        expect(sentCalls).toEqual([{ content: 'skip queue now', delivery: undefined, sessionId: PARENT_ID }]);
        expect(queuedDrafts).toEqual([]);
        expect(replyCalls).toEqual([]);
        expect(store.getState().permission[WORKER_ID]).toEqual([workerPerm]);
    });

    test('parent-owned permission still dismisses and queues send while leaving ownWork worker permission open', async () => {
        const parentPerm = makePermission('perm_parent', PARENT_ID);
        const workerPerm = makePermission('perm_worker', WORKER_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(WORKER_ID, {
                    parentID: PARENT_ID,
                    metadata: { openchamber: { kind: 'operator-child', parentID: PARENT_ID } },
                }),
            ],
            permission: {
                [PARENT_ID]: [parentPerm],
                [WORKER_ID]: [workerPerm],
            },
        });

        renderProbe({ text: 'after parent perm', sessionPhase: 'idle' });
        await act(async () => { await submission.handleSubmit(); });

        expect(sentCalls).toEqual([]);
        expect(queuedDrafts).toHaveLength(1);
        expect(replyCalls).toEqual([{ sessionID: PARENT_ID, requestID: 'perm_parent', reply: 'reject' }]);
        expect(store.getState().permission[PARENT_ID]).toBeUndefined();
        expect(store.getState().permission[WORKER_ID]).toEqual([workerPerm]);
    });

    test('ordinary OpenCode subagent permission still dismisses on direct send', async () => {
        const subagentPerm = makePermission('perm_subagent', SUBAGENT_ID);
        const store = childStores.ensureChild(DIR, { bootstrap: false });
        store.setState({
            session: [
                makeSession(PARENT_ID),
                makeSession(SUBAGENT_ID, { parentID: PARENT_ID }),
            ],
            permission: { [SUBAGENT_ID]: [subagentPerm] },
        });

        renderProbe({ text: 'cancel subagent perm', sessionPhase: 'idle' });
        await act(async () => { await submission.handleSubmit(); });

        expect(sentCalls).toEqual([]);
        expect(queuedDrafts).toHaveLength(1);
        expect(replyCalls).toEqual([{ sessionID: SUBAGENT_ID, requestID: 'perm_subagent', reply: 'reject' }]);
        expect(store.getState().permission[SUBAGENT_ID]).toBeUndefined();
    });
});

describe('useComposerSubmission overlapping send (#8939)', () => {
    const queuedRow = (id: string): QueuedMessage => ({
        id,
        content: `row ${id}`,
        text: `row ${id}`,
        createdAt: 1,
        sendConfig: { providerID: 'prov', modelID: 'mod', agent: 'build' },
    });

    beforeEach(() => {
        childStores.ensureChild(DIR, { bootstrap: false }).setState({
            session: [makeSession(PARENT_ID), makeSession(OTHER_ID)],
        });
    });

    for (const uploadTarget of ['btw', 'parallel'] as const) {
        test(`${uploadTarget} keeps small media for the receiving model even when the parent only accepts text`, async () => {
            const config = useConfigStore.getState();
            const projects = useProjectsStore.getState();
            const input = useInputStore.getState();
            useProjectsStore.setState({ projects: [{ id: 'project', path: DIR }], activeProjectId: 'project' });
            useConfigStore.setState({
                currentProviderId: 'prov', currentModelId: 'mod',
                getModelMetadata: (providerId, id) => ({ providerId, id, modalities: { input: id === 'viewer' ? ['text', 'video'] : ['text'] } }),
            });
            const error = spyOn(toast, 'error').mockReturnValue('failed');
            const save = spyOn(input, 'saveAttachmentsHeldForSend').mockResolvedValue(['clip.mp4']);
            try {
                input.setAttachedFiles([{
                    id: 'clip', file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }), filename: 'clip.mp4', mimeType: 'video/mp4',
                    size: 5, source: 'local', dataUrl: 'data:video/mp4;base64,dmlkZW8=', saveOnSend: true,
                }]);
                renderProbe({ text: 'Watch [clip.mp4]', sessionPhase: 'idle', uploadTarget });
                if (uploadTarget === 'parallel') {
                    act(() => parallelComposer.enter());
                    act(() => parallelComposer.addModel({ providerID: 'google', modelID: 'viewer' }));
                }
                await act(async () => { await submission.handleSubmit(); });
                expect(save).toHaveBeenCalledTimes(1);
                expect(save.mock.calls[0][3]?.mediaInputs).toContain('video');
                expect(sentCalls).toEqual([]);
            } finally {
                save.mockRestore();
                error.mockRestore();
                useInputStore.setState(input, true);
                useConfigStore.setState(config, true);
                useProjectsStore.setState(projects, true);
            }
        });
    }

    test('a second Enter during intake sends the message and its image once', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: 'see photo', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const first = submission.handleSubmit();
        renderProbe({ text: 'see photo', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const second = submission.handleSubmit();

        renderProbe({ text: 'see photo', sessionPhase: 'idle', filesToSend: ['photo.png'] });
        intake.resolve(true);
        await act(async () => { await Promise.all([first, second]); });

        expect(sentCalls).toEqual([{ content: 'see photo', delivery: undefined, sessionId: PARENT_ID, files: ['photo.png'] }]);
    });

    test('opening another session during intake does not send that draft (#8013)', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: 'photo caption', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const submit = submission.handleSubmit();
        renderProbe({ text: 'unfinished B', sessionPhase: 'idle', sessionId: OTHER_ID });
        intake.resolve(true);
        await act(async () => { await submit; });

        expect(sentCalls).toEqual([]);
    });

    test('a first Send waiting for a mention cannot submit after leaving and returning to No project', async () => {
        const read = deferred<void>();
        const started = deferred<void>();
        const props: ProbeProps = {
            text: 'old @file.txt', sessionPhase: 'idle', sessionId: null, draftTarget: 'chat',
            readOnSend: () => { started.resolve(); return read.promise; },
        };
        renderProbe(props);
        let send!: Promise<void>;
        await act(async () => { send = submission.handleSubmit(); await started.promise; });

        renderProbe({ ...props, draftTarget: 'project', directory: '/project' });
        renderProbe(props);
        act(() => liveText.set('edited draft'));
        read.resolve();
        await act(async () => { await send; });

        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('edited draft');
    });

    test('a new Send in the returning No project draft goes out once while the old read is still pending', async () => {
        const read = deferred<void>();
        const started = deferred<void>();
        let reads = 0;
        const props: ProbeProps = {
            text: 'old @file.txt', sessionPhase: 'idle', sessionId: null, draftTarget: 'chat',
            readOnSend: () => {
                reads += 1;
                if (reads !== 1) return Promise.resolve();
                started.resolve();
                return read.promise;
            },
        };
        renderProbe(props);
        let oldSend!: Promise<void>;
        await act(async () => { oldSend = submission.handleSubmit(); await started.promise; });
        renderProbe({ ...props, draftTarget: 'project', directory: '/project' });
        renderProbe(props);
        act(() => liveText.set('edited @file.txt'));

        try {
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls.map(({ content }) => content)).toEqual(['edited @file.txt']);
        } finally {
            read.resolve();
            await act(async () => { await oldSend; });
        }
        expect(sentCalls.map(({ content }) => content)).toEqual(['edited @file.txt']);
    });

    test('a late file-read failure does not report an error in the returning No project draft', async () => {
        const read = deferred<void>();
        const started = deferred<void>();
        const error = spyOn(toast, 'error').mockReturnValue('failed');
        const props: ProbeProps = {
            text: 'old @file.txt', sessionPhase: 'idle', sessionId: null, draftTarget: 'chat', readFailure: 'file.txt',
            readOnSend: () => { started.resolve(); return read.promise; },
        };
        try {
            renderProbe(props);
            let send!: Promise<void>;
            await act(async () => { send = submission.handleSubmit(); await started.promise; });
            renderProbe({ ...props, draftTarget: 'project', directory: '/project' });
            renderProbe(props);
            act(() => liveText.set('edited draft'));

            read.resolve();
            await act(async () => { await send; });
            expect(error).not.toHaveBeenCalled();
            expect(sentCalls).toEqual([]);
            expect(liveText.get()).toBe('edited draft');
        } finally {
            error.mockRestore();
        }
    });

    test('a stale first Send cannot clear attachments on the returning No project draft when it fails', async () => {
        const read = deferred<void>();
        const started = deferred<void>();
        const cleared: Array<ChatDraftIdentity | null> = [];
        const attachment: AttachedFile = {
            id: 'old', file: new File(['old'], 'old.txt'), filename: 'old.txt', mimeType: 'text/plain',
            size: 3, source: 'local', dataUrl: 'data:text/plain;base64,b2xk',
        };
        const props: ProbeProps = {
            text: 'old @file.txt', sessionPhase: 'idle', sessionId: null, draftTarget: 'chat',
            readOnSend: () => { started.resolve(); return read.promise; },
            attachedFiles: [attachment], onClearAttachedFiles: (owner) => cleared.push(owner),
        };
        sendFailure = new Error('offline');
        try {
            renderProbe(props);
            let send!: Promise<void>;
            await act(async () => { send = submission.handleSubmit(); await started.promise; });
            renderProbe({ ...props, draftTarget: 'project', directory: '/project' });
            renderProbe(props);
            act(() => liveText.set('edited draft'));

            read.resolve();
            await act(async () => { await send; });
            expect(sentCalls).toEqual([]);
            expect(cleared).toEqual([]);
            expect(liveText.get()).toBe('edited draft');
        } finally {
            sendFailure = null;
        }
    });

    test('a guest command that fails after leaving restores and reports against its own draft', async () => {
        const started = deferred<void>();
        const result = deferred<GuestResolveOutcome>();
        const unregister = registerGuestResolver('fixture-guest', async (request) => {
            expect(request).toEqual({ command: 'lookup', args: '42' });
            started.resolve();
            return result.promise;
        });
        const restored: Array<{ owner: string | null | undefined; text: string }> = [];
        const error = spyOn(toast, 'error').mockReturnValue('failed');
        const props: ProbeProps = {
            text: '/lookup 42', sessionPhase: 'idle', guestCommands: GUEST_COMMANDS,
            onRestoreDraft: (owner, text) => { restored.push({ owner: owner?.sessionId, text }); },
        };
        try {
            renderProbe(props);
            let send!: Promise<void>;
            await act(async () => { send = submission.handleSubmit(); await started.promise; });
            expect(liveText.get()).toBe('');
            renderProbe({ ...props, text: 'draft B', sessionId: OTHER_ID });
            result.resolve({ ok: false, reason: 'error', message: 'offline' });
            await act(async () => { await send; });
            expect(restored).toEqual([{ owner: PARENT_ID, text: '/lookup 42' }]);
            expect(error).toHaveBeenCalledTimes(1);
            expect(liveText.get()).toBe('draft B');
            expect(sentCalls).toEqual([]);
        } finally {
            unregister();
            error.mockRestore();
        }
    });

    test('a guest command result that arrives after leaving is attached to its own draft', async () => {
        const started = deferred<void>();
        const result = deferred<GuestResolveOutcome>();
        const unregister = registerGuestResolver('fixture-guest', async () => { started.resolve(); return result.promise; });
        const linked: Array<{ owner: string | null | undefined; ids: string[] }> = [];
        const props: ProbeProps = {
            text: '/lookup 42', sessionPhase: 'idle', guestCommands: GUEST_COMMANDS,
            onReferences: (owner, references) => { linked.push({ owner: owner?.sessionId, ids: references.flatMap((reference) => reference.kind === 'guest' ? [reference.id] : []) }); },
        };
        try {
            renderProbe(props);
            let send!: Promise<void>;
            await act(async () => { send = submission.handleSubmit(); await started.promise; });
            renderProbe({ ...props, text: 'draft B', sessionId: OTHER_ID });
            result.resolve({ ok: true, item: { providerId: 'fixture-guest', id: '42', title: 'Issue 42', url: 'https://example.test/42' } });
            await act(async () => { await send; });
            expect(linked).toEqual([{ owner: PARENT_ID, ids: ['42'] }]);
            expect(liveText.get()).toBe('draft B');
            expect(sentCalls).toEqual([]);
        } finally {
            unregister();
        }
    });

    test('a magic prompt that resolves after returning settles its unconfirmed send and restores its own draft', async () => {
        const started = deferred<void>();
        const result = deferred<Response>();
        const realFetch = globalThis.fetch.bind(globalThis);
        const network = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
            if (url.includes('/api/magic-prompts')) {
                started.resolve();
                return result.promise;
            }
            return realFetch(input, init);
        });
        const restored: Array<{ owner: string | null | undefined; text: string }> = [];
        const props: ProbeProps = {
            text: '/summary', sessionPhase: 'idle',
            onRestoreDraft: (owner, text) => { restored.push({ owner: owner?.sessionId, text }); },
        };
        try {
            renderProbe(props);
            let send!: Promise<void>;
            await act(async () => { send = submission.handleSubmit(); await started.promise; });
            expect(liveText.get()).toBe('');
            expect(unconfirmedFor('/summary').length).toBeGreaterThan(0);
            renderProbe({ ...props, text: 'draft B', sessionId: OTHER_ID });
            renderProbe({ ...props, text: 'edited draft' });
            result.resolve(Response.json({ version: 1, overrides: {} }));
            await act(async () => { await send; });
            expect(restored).toEqual([{ owner: PARENT_ID, text: '/summary' }]);
            expect(unconfirmedFor('/summary')).toEqual([]);
            expect(liveText.get()).toBe('edited draft');
            expect(sentCalls).toEqual([]);
        } finally {
            network.mockRestore();
        }
    });

    test('Send in another session goes out once while the first still waits for its attachment', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: 'draft A', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const sendA = submission.handleSubmit();
        renderProbe({ text: 'draft B', sessionPhase: 'idle', sessionId: OTHER_ID });
        await act(async () => { await submission.handleSubmit(); });

        const sentB = [{ content: 'draft B', delivery: undefined, sessionId: OTHER_ID }];
        expect(sentCalls).toEqual(sentB);

        liveText.set('next B');
        intake.resolve(true);
        await act(async () => { await sendA; });
        expect(sentCalls).toEqual(sentB);
        expect(liveText.get()).toBe('next B');
    });

    test('each queued row sent during intake goes out once beside the draft', async () => {
        const intake = deferred<boolean>();
        const rows = [queuedRow('q_1'), queuedRow('q_2')];
        const waiting: ProbeProps = { text: 'draft', sessionPhase: 'busy', queuedMessages: rows, waitForPendingAttachments: () => intake.promise };
        renderProbe(waiting);
        const sendRow = (id: string) => submission.handleSubmit({ queuedOnly: true, queuedMessageId: id, delivery: 'steer' });
        const sends = [sendRow('q_1'), sendRow('q_1'), sendRow('q_2'), submission.handleSubmit()];

        renderProbe({ ...waiting, waitForPendingAttachments: undefined });
        intake.resolve(true);
        await act(async () => { await Promise.all(sends); });

        expect(sentCalls.map(({ content }) => content).sort()).toEqual(['draft', 'row q_1', 'row q_2']);
    });

    test('a starter picked during intake leaves with the draft it was added to', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: 'caption', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const send = submission.handleSubmit();
        await act(async () => { await submission.handleSubmit({ presetText: 'Use the starter\ncaption' }); });
        expect(liveText.get()).toBe('Use the starter\ncaption');

        intake.resolve(false);
        await act(async () => { await send; });
        expect(sentCalls.map(({ content }) => content)).toEqual(['Use the starter\ncaption']);
        expect(liveText.get()).toBe('');
    });

    test('a ready reply reports back only when its message has left', async () => {
        const delivery = deferred<void>();
        deliveryGate = delivery.promise;
        try {
            renderProbe({ text: '', sessionPhase: 'idle' });
            const settled: Promise<void>[] = [];
            let isSettled = false;
            await act(async () => { await submission.handleSubmit({ presetText: 'Ship it.', onDispatched: (sent) => settled.push(sent) }); });
            void settled[0]?.then(() => { isSettled = true; });
            await act(async () => { await Promise.resolve(); });
            expect(sentCalls.map(({ content }) => content)).toEqual(['Ship it.']);
            expect(settled).toHaveLength(1);
            expect(isSettled).toBe(false);

            await act(async () => { delivery.resolve(); await settled[0]; });
            expect(isSettled).toBe(true);
        } finally {
            deliveryGate = null;
        }
    });

    test('a different starter stays in the composer while the first one is sent', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: '', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        const first = submission.handleSubmit({ presetText: 'starter one' });
        const repeated = submission.handleSubmit({ presetText: 'starter one' });
        expect(liveText.get()).toBe('');
        const other = submission.handleSubmit({ presetText: 'starter two' });

        intake.resolve(false);
        await act(async () => { await Promise.all([first, repeated, other]); });
        expect(sentCalls.map(({ content }) => content)).toEqual(['starter one']);
        expect(liveText.get()).toBe('starter two');
    });

    test('a Start and Send that becomes ready during intake keeps its text beside what was typed', async () => {
        const directory = `/spaces/${SPACE_ID}/app`;
        const space: SpaceEntry = {
            id: SPACE_ID, name: 'Space', placeId: 'docker', machine: null, projectDirectory: DIR,
            projectFolder: { path: DIR, found: true }, directory, state: 'exited', stoppedIdle: false,
            step: null, failure: null, network: { mode: 'allowlist', domains: [] }, grants: [], access: 'unknown',
            needsAccess: [], accessFailures: [], damage: null, setup: null,
        };
        const errorToast = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            useSpacesStore.setState({ journey: new Map([[SPACE_ID, space]]) });
            const shown: ProbeProps = { text: '', sessionPhase: 'idle', spaceTarget: { requestId: null, directory } };
            renderProbe(shown);
            await act(async () => { await submission.handleSubmit({ presetText: 'held starter' }); });

            const action = errorToast.mock.calls[0]?.[1]?.action;
            if (!isToastAction(action)) throw new Error('no Start and Send action');
            act(() => {
                useSpacesStore.getState().noteAction(SPACE_ID, { kind: 'running', action: 'start' });
                // SAFETY: the Start and Send handler reads nothing from the event.
                action.onClick(new Event('click') as never);
            });

            const intake = deferred<boolean>();
            renderProbe({ ...shown, text: 'typed since', waitForPendingAttachments: () => intake.promise });
            const send = submission.handleSubmit();
            act(() => {
                useSpacesStore.setState({ journey: new Map<string, SpaceEntry>([[SPACE_ID, { ...space, state: 'running' }]]) });
                useSpacesStore.getState().noteAction(SPACE_ID, null);
            });
            expect(liveText.get()).toContain('typed since');
            expect(liveText.get()).toContain('held starter');

            intake.resolve(false);
            await act(async () => { await send; });
            expect(sentCalls).toHaveLength(1);
            expect(sentCalls[0]?.content).toContain('held starter');
        } finally {
            errorToast.mockRestore();
        }
    });

    test('a command still running does not hold the next message', async () => {
        const undo = deferred<void>();
        const { handleSlashUndo } = useSessionUIStore.getState();
        useSessionUIStore.setState({ handleSlashUndo: () => undo.promise });
        try {
            renderProbe({ text: '/undo', sessionPhase: 'idle' });
            let command!: Promise<void>;
            await act(async () => { command = submission.handleSubmit(); });
            expect(liveText.get()).toBe('');

            renderProbe({ text: 'next message', sessionPhase: 'idle' });
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls.map(({ content }) => content)).toEqual(['next message']);

            undo.resolve(undefined);
            await act(async () => { await command; });
        } finally {
            useSessionUIStore.setState({ handleSlashUndo });
        }
    });

    test('expands snippets against the owning column directory instead of the main chat directory', async () => {
        const { useSnippetsStore } = await import('@/stores/useSnippetsStore');
        const mainDir = '/repo-main';
        const sideDir = '/nodes/f0f00f5875a1/home/dev/side';
        const priorSessionDir = useSessionUIStore.getState().currentSessionDirectory;
        const expandCalls: Array<{ text: string; directory?: string | null }> = [];
        const expandSpy = spyOn(useSnippetsStore.getState(), 'expandText').mockImplementation(async (text, directory) => {
            expandCalls.push({ text, directory });
            return directory === sideDir ? 'expanded from side' : 'expanded from main';
        });
        try {
            useSessionUIStore.setState({ currentSessionDirectory: mainDir });
            renderProbe({ text: '#deploy', sessionPhase: 'idle', directory: sideDir });
            await act(async () => { await submission.handleSubmit(); });

            expect(expandCalls).toEqual([{ text: '#deploy', directory: sideDir }]);
            expect(sentCalls.map(({ content }) => content)).toEqual(['expanded from side']);
        } finally {
            expandSpy.mockRestore();
            useSessionUIStore.setState({ currentSessionDirectory: priorSessionDir });
        }
    });

    test('does not post subsequent snippet expansions to a new server when runtime switches mid-expansion', async () => {
        const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
        const originalFetch = globalThis.fetch;
        const firstExpand = deferred<Response>();
        const postedUrls: string[] = [];
        let calls = 0;
        globalThis.fetch = async (input, init) => {
            const req = new Request(input, init);
            if (req.url.includes('/api/config/snippets/expand')) {
                postedUrls.push(req.url);
                calls += 1;
                if (calls === 1) return firstExpand.promise;
                return Response.json({ text: 'expanded on B' });
            }
            return new Response(null, { status: 404 });
        };
        try {
            switchRuntimeEndpoint({ apiBaseUrl: 'https://server-a.example', runtimeKey: 'host:server-a' });
            renderProbe({
                text: '#prompt-snip',
                sessionPhase: 'idle',
                queuedMessages: [{
                    id: 'q1',
                    content: '#queued-snip',
                    text: '#queued-snip',
                    createdAt: 1,
                }],
            });
            let submitPromise!: Promise<void>;
            await act(async () => { submitPromise = submission.handleSubmit(); });
            expect(postedUrls).toHaveLength(1);
            expect(new URL(postedUrls[0]).origin).toBe('https://server-a.example');

            switchRuntimeEndpoint({ apiBaseUrl: 'https://server-b.example', runtimeKey: 'host:server-b' });
            firstExpand.resolve(Response.json({ text: 'expanded on A' }));
            await act(async () => { await submitPromise; });

            expect(postedUrls.filter((url) => new URL(url).origin === 'https://server-b.example')).toEqual([]);
            expect(sentCalls).toEqual([]);
            expect(restoredQueuedCalls).toEqual([{ count: 1, runtimeKey: 'host:server-a' }]);
        } finally {
            globalThis.fetch = originalFetch;
            switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'url:default' });
        }
    });
});
