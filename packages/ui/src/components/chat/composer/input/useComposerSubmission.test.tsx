import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Action } from 'sonner';

import { OpenCode } from '@opencode/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { I18nProvider } from '@/lib/i18n';
import { useQueueActionScope } from '@/hooks/useQueueActionScope';
import { opencodeClient } from '@/lib/opencode/client';
import type { PermissionRequest, Session } from '@/lib/opencode/model';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { QueuedMessage } from '@/stores/messageQueueStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { toast } from '@/components/ui';
import type { SpaceTarget } from '@/lib/spaces/space-model-offer';
import type { SpaceEntry } from '@/lib/spaces/spaces-api';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { ChildStoreManager } from '@/sync/child-store';
import { setActionRefs, setOptimisticRefs } from '@/sync/session-actions';
import { setSyncRefs } from '@/sync/sync-refs';
import { createComposerText } from '../state/composerText';
import { useParallelComposer } from '../parallel/useParallelComposer';
import type { ComposerSendHandlers } from './composerSendHandlers';
import { useComposerSubmission } from './useComposerSubmission';

const DIR = '/repo';
const PARENT_ID = 'ses_parent';
const OTHER_ID = 'ses_other';
const WORKER_ID = 'ses_worker';
const SUBAGENT_ID = 'ses_subagent';
const SPACE_ID = 'a1b2c3d4e5f6';
let liveText = createComposerText('');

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

type SentCall = {
    content: string;
    delivery?: 'steer';
    sessionId?: string;
    files?: string[];
};

let submission: ReturnType<typeof useComposerSubmission>;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let childStores: ChildStoreManager;
let replySpy: ReturnType<typeof spyOn>;
const sentCalls: SentCall[] = [];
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
    text: string;
    sessionPhase: 'idle' | 'busy' | 'retry';
    queuedMessages?: QueuedMessage[];
    autoReviewRunning?: boolean;
    waitForPendingAttachments?: () => Promise<boolean>;
    sessionId?: string;
    directory?: string;
    filesToSend?: string[];
    spaceTarget?: SpaceTarget | null;
};

function Probe({
    text,
    sessionPhase,
    queuedMessages = [],
    autoReviewRunning = false,
    waitForPendingAttachments,
    sessionId = PARENT_ID,
    directory = DIR,
    filesToSend = [],
    spaceTarget = null,
}: ProbeProps) {
    const composerText = React.useMemo(() => createComposerText(text), [text]);
    liveText = composerText;
    const parallel = useParallelComposer({
        enabled: false,
        draftOpen: false,
        draftProjectId: null,
        text: composerText,
        setMessage: () => {},
    });
    const runtimeKey = getRuntimeKey();
    const identity = React.useMemo(
        () => ({ runtimeKey, directory, sessionId }),
        [directory, runtimeKey, sessionId],
    );
    const target = React.useMemo(
        () => ({ runtimeKey, directory, sessionId }),
        [directory, runtimeKey, sessionId],
    );

    submission = useComposerSubmission({
        i18n: { t: (key) => key },
        attachmentWork: { waitForPendingAttachments: waitForPendingAttachments ?? (async () => false) },
        largePasteState: { largeTextPasteOffer: null },
        draftText: {
            confirmedMentionsRef: { current: new Set() },
            setMessage: (value) => liveText.set(value),
            currentChatDraftIdentityRef: { current: identity },
            composerText,
        },
        historySearchState: { setPromptHistorySearch: () => {} },
        editorState: { composerRef: { current: null } },
        column: { openTimelineDialog: () => {} },
        sending: {
            sendMessage: async (content, _providerID, _modelID, _agent, attachments, _agentMention, _additionalParts, _variant, _inputMode, options) => {
                const sent: SentCall = {
                    content,
                    delivery: options?.delivery,
                    sessionId: options?.target?.sessionId ?? options?.sessionId,
                };
                if (attachments && attachments.length > 0) {
                    sent.files = attachments.map((file) => file.filename);
                }
                sentCalls.push(sent);
            },
        },
        inlineContext: {
            isMobileCommentOpen: () => false,
            hasDrafts: false,
            attachmentsToSend: () => filesToSend.map((filename) => ({
                id: filename,
                filename,
                dataUrl: 'data:image/png;base64,aW1hZ2U=',
                mimeType: 'image/png',
                size: 5,
                source: 'local' as const,
                file: new File(['image'], filename, { type: 'image/png' }),
            })),
            inlineDraftTarget: null,
            consumeDrafts: () => [],
        },
        sendHandlers,
        sendAvailability: {
            pendingFirstSend: null,
            composerQueuedMessages: queuedMessages,
            getCurrentInputSnapshot: () => ({ message: liveText.get(), hasContent: liveText.get().trim().length > 0 }),
            hasQueuedMessages: queuedMessages.length > 0,
        },
        sessionScope: {
            isBtwActive: false,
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
            newSessionDraftOpen: false,
            newSessionDraft: {
                draftId: 0,
                open: false,
                directoryOverride: null,
                parentID: null,
                target: 'project',
            },
            btwDirectory: null,
            currentSessionDirectoryForSync: DIR,
            currentDirectory: DIR,
            snippetDirectory: directory,
            attachedFiles: [],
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
            clearAttachedFiles: () => {},
            btwComposerSessionId: null,
            sessionFolder: { tracked: false, missing: false, confirmed: false, recheck: () => {}, markMissing: () => {}, clearSendMark: () => {} },
            spaceTarget,
        },
        parallelRun: { parallel },
        sessionLifecycle: { sessionPhase, autoReviewRunning },
        queueState: {
            messageQueueTarget: target,
            queueActionScope: useQueueActionScope(sessionId),
            takeForSend: async (_target, messageId) => {
                const taken = queuedMessages.filter((message) => !takenRows.has(message.id) && (!messageId || message.id === messageId));
                for (const message of taken) takenRows.add(message.id);
                return taken;
            },
        },
        selection: {
            effectiveBtwSelection: { model: null, agent: undefined, variant: undefined },
            currentProviderId: 'prov',
            currentModelId: 'mod',
            currentAgentName: 'build',
            currentVariant: undefined,
            mailboxTarget: null,
        },
        language: {
            readSessionMentionsBeforeSend: async () => true,
            guestCommands: [],
            availableSkills: [],
            linkedReferences: [],
            referenceLinksIn: () => [],
            sessionMentionsIn: () => [],
        },
        preferences: { isMobile: false },
        expansion: { setExpandedInput: () => {} },
        permissionSettings: { pendingBtwPermissionMode: undefined },
        runtime: { runtimeTrackers: undefined },
        draftHistory: {
            handoffDraft: () => {},
            restoreDraft: () => {},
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
            prepareReadOnSendMentions: async () => ({ status: 'ready', prepared: new Map() }),
            mentionableAgents: () => [],
            extractInlineFileMentions: (value) => ({ sanitizedText: value, attachments: [] }),
            sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
        },
        referenceDrafts: { updateLinkedReferencesFor: () => {} },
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
    root = createRoot(dom.container);
    sentCalls.length = 0;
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
    setOptimisticRefs(() => {}, () => {});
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

    const sendToNewChat = async (delivery: 'fork' | 'detach', navigating = false) => {
        const directory = '/repo/worktree';
        const selected: QueuedMessage = {
            ...queuedRow('selected'), text: 'expanded prompt',
            sendConfig: { providerID: 'saved', modelID: 'large', variant: 'high', agent: 'plan', keepSessionAgent: true, keepSessionModel: true },
            context: [{ kind: 'synthetic', text: 'attached context' }],
            attachments: [{
                id: 'file', filename: 'note.txt', mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,eA==',
                size: 1, source: 'local', file: new File(['x'], 'note.txt'),
            }],
        };
        const store = childStores.ensureChild(directory, { bootstrap: false });
        store.setState({
            session: [makeSession(PARENT_ID, { directory })],
            session_status: { [PARENT_ID]: { type: 'busy' } },
            message: { [PARENT_ID]: [
                { id: 'answer', sessionID: PARENT_ID, role: 'assistant', agent: 'build', providerID: 'prov', modelID: 'mod', time: { created: 1, completed: 2 } },
                { id: 'running', sessionID: PARENT_ID, role: 'user', time: { created: 3 } },
            ] },
        });
        const previous = useSessionUIStore.getState();
        const projects = useProjectsStore.getState().projects;
        useProjectsStore.setState({ projects: [{ id: 'worktree', path: directory }] });
        const network = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
        const destination = async () => {
            if (navigating) await useSessionUIStore.getState().setCurrentSession('ses_pending', '/unlisted');
            return makeSession('ses_fresh', { directory });
        };
        const create = spyOn(opencodeClient, 'createSession').mockImplementation(destination);
        const fork = spyOn(opencodeClient, 'forkSession').mockImplementation(destination);
        const get = spyOn(opencodeClient, 'getSession').mockResolvedValue(makeSession('ses_fresh', { directory, agent: 'build' }));
        const send = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('msg_new');
        try {
            renderProbe({ directory, text: 'unsent', sessionPhase: 'busy', autoReviewRunning: navigating, queuedMessages: [queuedRow('keep'), selected] });
            const submit = () => submission.handleSubmit({ queuedOnly: true, queuedMessageId: selected.id, delivery });
            await act(async () => { await Promise.all([submit(), submit()]); });
            expect([...takenRows]).toEqual(['selected']);
            if (delivery === 'fork') {
                expect(create).not.toHaveBeenCalled();
                expect(fork.mock.calls).toEqual([[PARENT_ID, { before: 'running', directory }]]);
            } else {
                expect(fork).not.toHaveBeenCalled();
                expect(create.mock.calls).toEqual([[{
                    model: { providerID: 'saved', id: 'large', variant: 'high' }, agent: 'plan',
                    id: undefined, title: undefined, metadata: undefined,
                }, directory]]);
            }
            expect(send).toHaveBeenCalledTimes(1);
            expect(await send.mock.calls[0][0].resolveSelection?.()).toEqual({
                model: { providerID: 'saved', id: 'large', variant: 'high' }, agent: 'plan',
            });
            expect(send.mock.calls[0][0]).toMatchObject({
                id: 'ses_fresh', directory, text: 'expanded prompt',
                files: [{ filename: 'note.txt', url: 'data:text/plain;base64,eA==' }],
                context: [{ text: 'attached context' }],
            });
            expect(useSessionUIStore.getState().currentSessionId).toBe(navigating ? previous.currentSessionId : 'ses_fresh');
            expect(store.getState().session_status[PARENT_ID]?.type).toBe('busy');
            expect(liveText.get()).toBe('unsent');
            expect(sentCalls).toEqual([]);
        } finally {
            create.mockRestore();
            fork.mockRestore();
            get.mockRestore();
            send.mockRestore();
            network.mockRestore();
            useSessionUIStore.setState(previous);
            useProjectsStore.setState({ projects });
        }
    };

    for (const delivery of ['fork', 'detach'] as const) {
        test(`${delivery} sends only the selected row in the same worktree`, () => sendToNewChat(delivery));
        test(`${delivery} works during auto-review and respects navigation during creation`, () => sendToNewChat(delivery, true));
    }

    test('fork keeps the message queued when no reply has finished', async () => {
        const history = spyOn(opencodeClient, 'getSessionMessages').mockResolvedValue({ items: [], cursor: {} });
        const notice = spyOn(toast, 'error');
        try {
            renderProbe({ text: 'unsent', sessionPhase: 'busy', queuedMessages: [queuedRow('q')] });
            await act(async () => { await submission.handleSubmit({ queuedOnly: true, queuedMessageId: 'q', delivery: 'fork' }); });
            expect(notice.mock.calls[0]?.[0]).toBe('chat.chatInput.toast.forkNothingToFork');
            expect(takenRows.size).toBe(0);
            expect(sentCalls).toEqual([]);
        } finally {
            history.mockRestore();
            notice.mockRestore();
        }
    });

    test('a failed new chat restores the taken row without sending to the busy session', async () => {
        const create = spyOn(opencodeClient, 'createSession').mockRejectedValue(new Error('offline'));
        try {
            renderProbe({ text: 'unsent', sessionPhase: 'busy', queuedMessages: [queuedRow('q')] });
            await act(async () => { await submission.handleSubmit({ queuedOnly: true, queuedMessageId: 'q', delivery: 'detach' }); });
            expect(restoredQueuedCalls).toEqual([{ count: 1, runtimeKey: getRuntimeKey() }]);
            expect(sentCalls).toEqual([]);
            expect(liveText.get()).toBe('unsent');
        } finally {
            create.mockRestore();
        }
    });

    for (const [outcome, error, key] of [
        ['rejected', new Error('prompt rejected'), 'chat.queuedMessage.newChatFailed'],
        ['unconfirmed', new TypeError('Failed to fetch'), 'chat.queuedMessage.transferUnconfirmed'],
    ] as const) test(`${outcome} fork delivery restores the row and offers to open the destination`, async () => {
        const previous = useSessionUIStore.getState();
        const projects = useProjectsStore.getState().projects;
        useProjectsStore.setState({ projects: [{ id: 'proj_1', path: DIR }] });
        const get = spyOn(opencodeClient, 'getSession').mockResolvedValue(makeSession('ses_fork'));
        const history = spyOn(opencodeClient, 'getSessionMessages').mockResolvedValue({
            cursor: {}, items: [
                { info: { id: 'prompt', role: 'user', sessionID: PARENT_ID, time: { created: 3 } }, parts: [] },
                { info: { id: 'reply', role: 'assistant', sessionID: PARENT_ID, agent: 'build', providerID: 'prov', modelID: 'mod', time: { created: 1, completed: 2 } }, parts: [] },
            ],
        });
        const fork = spyOn(opencodeClient, 'forkSession').mockResolvedValue(makeSession('ses_fork'));
        const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValue(error);
        const notice = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            renderProbe({ text: 'unsent', sessionPhase: 'busy', queuedMessages: [queuedRow('q')] });
            await act(async () => { await submission.handleSubmit({ queuedOnly: true, queuedMessageId: 'q', delivery: 'fork' }); });
            expect(send.mock.calls.map(([params]) => params.id)).toEqual(['ses_fork']);
            expect(restoredQueuedCalls).toEqual([{ count: 1, runtimeKey: getRuntimeKey() }]);
            expect(useSessionUIStore.getState().currentSessionId).toBe(previous.currentSessionId);
            expect(notice.mock.calls.at(-1)?.[0]).toBe(key);
            const action = notice.mock.calls.at(-1)?.[1]?.action;
            if (!isToastAction(action)) throw new Error('missing destination action');
            await act(async () => {
                // SAFETY: Open chat reads nothing from the click event.
                action.onClick(new Event('click') as never);
            });
            expect(useSessionUIStore.getState().currentSessionId).toBe('ses_fork');
        } finally {
            notice.mockRestore();
            get.mockRestore();
            useProjectsStore.setState({ projects });
            history.mockRestore();
            fork.mockRestore();
            send.mockRestore();
            useSessionUIStore.setState(previous);
        }
    });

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
