import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Action } from 'sonner';

import { OpenCode } from '@opencode/client';
import * as metadata from '@/lib/video/metadata';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useConnectionRecoveryStore } from '@/components/connection/connectionRecovery';
import { I18nProvider } from '@/lib/i18n';
import * as gitHttp from '@/lib/gitApiHttp';
import { createContextPart } from '@/lib/messages/contextParts';
import { runNextTask } from '@/lib/timing/runNextTask';
import { getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { opencodeClient } from '@/lib/opencode/client';
import type { PermissionRequest, Session } from '@/lib/opencode/model';
import { useAuthSessionStore } from '@/lib/runtime-auth-expiry';
import { getRuntimeKey } from '@/lib/runtime-switch';
import * as trackerStatus from '@/lib/trackers/sessionStatus';
import type { QueuedMessage } from '@/stores/messageQueueStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useDraftAttachedFiles, useInputStore } from '@/sync/input-store';
import { attachmentsCitedIn } from '@/lib/attachmentIdentity';
import { toast } from '@/components/ui';
import type { SpaceTarget } from '@/lib/spaces/space-model-offer';
import type { SpaceEntry } from '@/lib/spaces/spaces-api';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import * as spaceRepair from '@/lib/spaces/space-repair';
import { useSessionUIStore, type NewSessionDraftState } from '@/sync/session-ui-store';
import { NEW_CHAT_DRAFT_DIRECTORY, resolveChatDraftIdentity, resolveWorkDraftComposerKey } from './composerDraftIdentity';
import { ChildStoreManager } from '@/sync/child-store';
import { setActionRefs, setOptimisticRefs } from '@/sync/session-actions';
import * as sessionLinks from '@/sync/session-archive-batch';
import { setSyncRefs } from '@/sync/sync-refs';
import type { ComposerReference } from '../composerReferences';
import { sharedPageChipFor } from '../../sharePages/received/addReceivedPageToChat';
import { createComposerText } from '../state/composerText';
import { getInlineCommentDraftKey, useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { setPanelCommentSaver } from '@/lib/contextWindow/panelCommentEdits';
import { fileCommentKey, fileCommentStore } from '@/lib/unfinishedComments';
import { useParallelComposer } from '../parallel/useParallelComposer';
import { useMultiRunStore } from '@/stores/useMultiRunStore';
import { heldVideoFixture } from './videoSubmission.test-utils';
import { beginPreparation, type ComposerSendHandlers } from './composerSendHandlers';
import { offerComposerVideo, useComposerVideoOffer, videoDraftKey } from './useComposerFileIntake';
import { useComposerSubmission } from './useComposerSubmission';

const DIR = '/repo';
const originalSession = useSessionUIStore.getState();
const PARENT_ID = 'ses_parent';
const OTHER_ID = 'ses_other';
const WORKER_ID = 'ses_worker';
const SUBAGENT_ID = 'ses_subagent';
const SPACE_ID = 'a1b2c3d4e5f6';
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

const startAndSend = (action: Action | React.ReactNode | undefined) => {
    if (!isToastAction(action)) throw new Error('no Start and Send action');
    act(() => {
        useSpacesStore.getState().noteAction(SPACE_ID, { kind: 'running', action: 'start' });
        // SAFETY: the Start and Send handler reads nothing from the event.
        action.onClick(new Event('click') as never);
    });
};

const stoppedSpace = (): SpaceEntry => ({
    id: SPACE_ID, name: 'Space', placeId: 'docker', machine: null, projectDirectory: DIR,
    projectFolder: { path: DIR, found: true }, directory: `/spaces/${SPACE_ID}/app`, state: 'exited', stoppedIdle: false,
    step: null, failure: null, network: { mode: 'allowlist', domains: [] }, grants: [], access: 'unknown',
    needsAccess: [], accessFailures: [], damage: null, setup: null,
});

type SentCall = {
    content: string;
    delivery?: 'steer';
    sessionId?: string;
    files?: string[];
    context?: string;
};

let submission: ReturnType<typeof useComposerSubmission>;
const resumedSubmissions: Promise<void>[] = [];
const finishResumedSends = () => act(async () => { await Promise.all(resumedSubmissions); });
let parallelComposer: ReturnType<typeof useParallelComposer>;
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let childStores: ChildStoreManager;
let replySpy: ReturnType<typeof spyOn>;
let replyGate: Promise<boolean> | undefined;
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
    restored?: (owner: ChatDraftIdentity | null, text: string) => void;
    sendMessage?: ReturnType<typeof useSessionUIStore.getState>['sendMessage'];
    mentionRead?: Promise<void>;
    takeWait?: Promise<void>;
    references?: ComposerReference[];
    reveal?: React.Dispatch<React.SetStateAction<string | null>>;
    text: string;
    sessionPhase: 'idle' | 'busy' | 'retry';
    queuedMessages?: QueuedMessage[];
    waitForPendingAttachments?: () => Promise<boolean>;
    missingFolder?: boolean;
    sessionId?: string;
    draft?: NewSessionDraftState;
    directory?: string;
    filesToSend?: string[];
    uploadTarget?: 'btw' | 'parallel' | 'send' | 'video';
    inputMode?: 'normal' | 'shell';
    spaceTarget?: SpaceTarget | null;
    commentTarget?: InlineCommentDraftTarget | null;
};

function Probe({
    restored,
    sendMessage,
    mentionRead,
    takeWait,
    references = [],
    reveal,
    text,
    sessionPhase,
    queuedMessages = [],
    waitForPendingAttachments,
    missingFolder = false,
    sessionId: existingSession = PARENT_ID,
    draft,
    directory = DIR,
    filesToSend = [],
    uploadTarget,
    inputMode = 'normal',
    spaceTarget = null,
    commentTarget = null,
}: ProbeProps) {
    const sessionId = draft ? null : existingSession;
    const composerText = React.useMemo(() => createComposerText(text), [text]);
    liveText = composerText;
    const parallel = useParallelComposer({
        enabled: uploadTarget === 'parallel',
        draftOpen: uploadTarget === 'parallel',
        draftProjectId: draft?.selectedProjectId ?? null,
        text: composerText,
        setMessage: (value) => liveText.set(value),
    });
    parallelComposer = parallel;
    const runtimeKey = getRuntimeKey();
    const composerId = draft ? resolveWorkDraftComposerKey(draft) : sessionId;
    const identity = React.useMemo(
        () => ({ runtimeKey, directory, sessionId: composerId }),
        [directory, runtimeKey, composerId],
    );
    const target = React.useMemo(
        () => ({ runtimeKey, directory, sessionId }),
        [directory, runtimeKey, sessionId],
    );

    const attachedFiles = useDraftAttachedFiles(identity);
    const newSessionDraft = draft ?? {
        draftId: 0, open: false, directoryOverride: null, parentID: null, target: 'project' as const,
    };
    useComposerVideoOffer(composerRef, videoDraftKey(identity, null));
    React.useLayoutEffect(() => { shownDraft.current = identity; }, [identity]);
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
            sendMessage: sendMessage ?? (async (content, _providerID, _modelID, _agent, attachments, _agentMention, additionalParts, _variant, _inputMode, options) => {
                const sent: SentCall = {
                    content,
                    delivery: options?.delivery,
                    sessionId: options?.target?.sessionId ?? options?.sessionId,
                };
                if (attachments && attachments.length > 0) {
                    sent.files = attachments.map((file) => file.filename);
                }
                if (commentTarget) sent.context = (additionalParts ?? []).map((part) => part.text).join('\n');
                sentCalls.push(sent);
                if (deliveryGate) await deliveryGate;
                if (sendFailure) throw sendFailure;
            }),
        },
        inlineContext: {
            isMobileCommentOpen: () => false,
            hasDrafts: commentTarget !== null,
            attachmentsToSend: (message) => uploadTarget === 'video' ? attachmentsCitedIn(message, attachedFiles) : uploadTarget ? useInputStore.getState().attachedFiles : filesToSend.map((filename) => ({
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
            newSessionDraftOpen: Boolean(draft),
            newSessionDraft,
            btwDirectory: null,
            currentSessionDirectoryForSync: DIR,
            currentDirectory: DIR,
            snippetDirectory: directory,
            attachedFiles: uploadTarget === 'video' ? attachedFiles : [],
            inputMode,
            btwSessionId: null,
            activeRuntimeKey: runtimeKey,
            chatDraftIdentity: identity,
            immediateBtwSubmitRef: { current: null },
            sendHeldByMissingFolder: () => missingFolder,
            setReviewDialogOpen: () => {},
            consumePendingSyntheticParts: () => null,
            isPromotedBtwSession: false,
            projectActionsRef: { current: null },
            clearAttachedFiles: useInputStore.getState().clearAttachedFiles,
            btwComposerSessionId: null,
            sessionFolder: { tracked: missingFolder, missing: missingFolder, confirmed: missingFolder, recheck: () => {}, markMissing: () => {}, clearSendMark: () => {} },
            spaceTarget,
        },
        parallelRun: { parallel },
        sessionLifecycle: { sessionPhase, autoReviewRunning: false },
        queueState: {
            messageQueueTarget: target.sessionId ? { ...target, sessionId: target.sessionId } : null,
            takeForSend: async (_target, messageId) => {
                if (takeWait) await takeWait;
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
            guestCommands: [{ guestId: 'offline', guestName: 'Offline', nodeId: 'missing', command: { name: 'task' } }],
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
            restoreDraft: (owner, text) => restored?.(owner, text),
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
                if (mentionRead) await mentionRead;
                return { status: 'ready', prepared: new Map() };
            },
            mentionableAgents: () => [],
            extractInlineFileMentions: (value) => ({ sanitizedText: value, attachments: [] }),
            sanitizeAttachmentsForSend: (attachments) => [...(attachments ?? [])],
        },
        referenceDrafts: { updateLinkedReferencesFor: () => {} },
        queueActions: { restoreQueuedToDraft: (messages, key) => { restoredQueuedCalls.push({ count: messages.length, runtimeKey: key }); } },
    });
    const { handleSubmit } = submission;
    sendHandlers.handleSubmitRef.current = (options) => {
        const pending = handleSubmit(options);
        resumedSubmissions.push(pending);
        return pending;
    };
    return null;
}

const parallelDraft: NewSessionDraftState = { draftId: 500, open: true, target: 'project', selectedProjectId: 'project', directoryOverride: DIR, parentID: null };
const parallelOwner = () => ({ runtimeKey: getRuntimeKey(), directory: DIR, sessionId: null });

const renderProbe = (props: ProbeProps) => act(() => {
    const draft = props.draft ?? (props.uploadTarget === 'parallel' && !props.sessionId ? parallelDraft : undefined);
    if (draft === parallelDraft) useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: draft });
    root.render(
        <I18nProvider>
            <Probe {...props} draft={draft} />
        </I18nProvider>,
    );
});

beforeEach(() => {
    dom = installHookTestDom();
    Object.assign(window, { requestAnimationFrame: (run: () => void) => { runNextTask(run); return 0; }, cancelAnimationFrame: () => undefined });
    root = createRoot(dom.container);
    sentCalls.length = 0;
    resumedSubmissions.length = 0;
    sendFailure = null;
    takenRows.clear();
    sendHandlers.preparationsRef.current.clear();
    queuedDrafts.length = 0;
    restoredQueuedCalls.length = 0;
    replyCalls.length = 0;
    replyGate = undefined;

    useConfigStore.setState({ isConnected: true, hasEverConnected: true });
    useSessionUIStore.setState({ currentSessionId: PARENT_ID, currentSessionDirectory: DIR });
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
        return replyGate ?? true;
    });
});

afterEach(() => {
    act(() => { root.unmount(); });
    replySpy.mockRestore();
    useSessionUIStore.setState(originalSession, true);
    useSpacesStore.getState().resetForRuntimeSwitch();
    dom.restore();
});

describe('held video in an existing worktree', () => {
    const root = '/checkouts/feature';
    const folder = `${root}/app`;
    const project = { id: 'project', path: '/primary/app' };
    const text = 'Watch [clip.mp4]';

    for (const destination of ['primary', 'No project', 'second worktree']) for (const parallel of [false, true]) {
        if (parallel && destination === 'No project') continue;
        test(`fresh ${parallel ? 'parallel launch' : 'Send'} after switching to ${destination}`, async () => {
            const projects = useProjectsStore.getState();
            const directoryState = useDirectoryStore.getState();
            const second = '/checkouts/other';
            const next = destination === 'No project' ? null : destination === 'primary' ? project.path : second;
            const f = heldVideoFixture(null, []);
            const launch = spyOn(useMultiRunStore.getState(), 'createMultiRun').mockResolvedValue({
                groupSlug: 'test', groupKey: 'test', sessionIds: ['one', 'two'], firstSessionId: 'one', failedCount: 0,
            });
            const mocks = [launch, spyOn(useUIStore.getState(), 'setRunOverviewKey').mockImplementation(() => {}),
                spyOn(gitHttp, 'resolveGitRepositoryPrefix').mockResolvedValue('app'),
                spyOn(gitHttp, 'validateWorktreeDirectory').mockImplementation(async (resolvedCwd, resolvedWorktreeRoot) =>
                    ({ valid: true, insideWorktreeRoot: true, resolvedWorktreeRoot, resolvedCwd })),
                spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4, duration: 5 }),
                spyOn(opencodeClient, 'getDirectoryAvailability').mockResolvedValue('available'),
                spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/fixture', chatsRoot: '/fixture/chats' }),
                spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => ({ success: true, path }))];
            try {
                useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
                useDirectoryStore.setState({ currentDirectory: project.path, homeDirectory: '/fixture', isHomeReady: true,
                    setDirectory: currentDirectory => useDirectoryStore.setState({ currentDirectory }) });
                const firstReady = deferred<void>();
                const secondReady = deferred<void>();
                useConfigStore.setState({ activateDirectory: async path => {
                    if (path === folder) firstReady.resolve();
                    if (path === `${second}/app`) secondReady.resolve();
                } });
                useSessionUIStore.setState({ availableWorktreesByProject: new Map([[project.path,
                    [root, second].map(path => ({ path, projectDirectory: project.path, branch: 'topic', label: 'topic' }))]]) });
                const ui = useSessionUIStore.getState();
                ui.openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path });
                ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: root });
                await firstReady.promise;
                const first = useSessionUIStore.getState().newSessionDraft;
                expect(first.worktreeStartDirectory).toEqual({ worktreeRoot: root, directory: folder });
                ui.setNewSessionDraftTarget({ projectId: next ? project.id : NEW_CHAT_DRAFT_DIRECTORY, directoryOverride: next });
                if (next === second) await secondReady.promise;
                const destinationFolder = next ?? await ui.prepareChatDraftDirectory();
                if (!next) expect(destinationFolder?.startsWith('/fixture/chats/')).toBe(true);
                const draft = useSessionUIStore.getState().newSessionDraft;
                expect(draft.draftId).toBe(first.draftId);
                const owner = resolveChatDraftIdentity(null);
                if (!owner) throw new Error('The selected draft has no attachment slot');
                expect(owner.directory).toBe(next ?? NEW_CHAT_DRAFT_DIRECTORY);
                const input = useInputStore.getState();
                input.selectAttachmentDraft(owner);
                const video = new File(['clip'], 'clip.mp4', { type: 'video/mp4' });
                expect(await input.addAttachedFile(video, owner, undefined, { saveOnSend: 'reference' })).toBe(true);
                useConfigStore.setState({ currentProviderId: 'prov', currentModelId: 'mod' });
                renderProbe({ draft, directory: owner.directory, text, sessionPhase: 'idle', uploadTarget: parallel ? 'parallel' : 'video' });
                if (parallel) {
                    act(() => parallelComposer.enter());
                    act(() => parallelComposer.addModel({ providerID: 'other', modelID: 'second' }));
                }
                expect(f.write).not.toHaveBeenCalled();
                await act(async () => { await submission.handleSubmit(); });
                const expected = parallel ? project.path : next === second ? `${second}/app` : destinationFolder;
                expect(f.write.mock.calls.map(call => call[0])).toEqual([expected]);
                expect(f.write.mock.calls[0][1][0].bytes).toBe(video);
                expect(sentCalls.map(call => call.files)).toEqual(parallel ? [] : [['clip.mp4']]);
                expect(launch).toHaveBeenCalledTimes(parallel ? 1 : 0);
            } finally {
                mocks.forEach(mock => mock.mockRestore());
                act(() => { f.restore(); useProjectsStore.setState(projects, true); useDirectoryStore.setState(directoryState, true); });
            }
        });
    }

    for (const mode of ['Send', 'parallel'] as const) {
        const parallel = mode === 'parallel';
        for (const state of ['root', 'subfolder', 'pending', 'wrong root', 'outside', 'during intake', 'pending attachments', 'during upload']) {
            test(`${mode}: ${state}`, async () => {
                const projects = useProjectsStore.getState();
                const directoryState = useDirectoryStore.getState();
                const start = state === 'pending' ? null : state === 'root' ? root : state === 'outside' ? `${root}-other/app` : folder;
                const draft = { ...parallelDraft, directoryOverride: root,
                    worktreeStartDirectory: { worktreeRoot: state === 'wrong root' ? '/another' : root, directory: start } };
                const owner = { runtimeKey: getRuntimeKey(), directory: root, sessionId: null };
                const f = heldVideoFixture(getChatDraftIdentityKey(owner));
                const probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4, duration: 5 });
                const launch = spyOn(useMultiRunStore.getState(), 'createMultiRun').mockResolvedValue({
                    groupSlug: 'test', groupKey: 'test', sessionIds: ['one', 'two'], firstSessionId: 'one', failedCount: 0,
                });
                const overview = spyOn(useUIStore.getState(), 'setRunOverviewKey').mockImplementation(() => {});
                try {
                    useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
                    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: draft });
                    useConfigStore.setState({ currentProviderId: 'prov', currentModelId: 'mod' });
                    const changeFolder = () => useSessionUIStore.getState().setDraftWorktreeStartDirectory(draft.draftId, root, `${root}/moved`);
                    const read = deferred<boolean>();
                    const props: ProbeProps = { draft, directory: root, text, sessionPhase: 'idle', uploadTarget: parallel ? 'parallel' : 'video' };
                    renderProbe({ ...props,
                        waitForPendingAttachments: async () => {
                            if (state === 'pending attachments') return read.promise;
                            if (state === 'during intake') changeFolder();
                            return false;
                        } });
                    if (parallel) {
                        act(() => parallelComposer.enter());
                        act(() => parallelComposer.addModel({ providerID: 'other', modelID: 'second' }));
                    }
                    if (state === 'during upload') f.write.mockImplementationOnce(async () => {
                        changeFolder();
                        return [{ filename: 'clip.mp4', path: '/saved/clip.mp4' }];
                    });
                    if (state === 'pending attachments') {
                        let sending!: Promise<void>;
                        await act(async () => { sending = submission.handleSubmit(); });
                        changeFolder();
                        renderProbe({ ...props, draft: useSessionUIStore.getState().newSessionDraft });
                        await act(async () => { read.resolve(true); await sending; });
                    } else await act(async () => { await submission.handleSubmit(); });
                    const ready = state === 'root' || state === 'subfolder';
                    expect(f.write.mock.calls.map(call => call[0])).toEqual(ready || state === 'during upload' ? [parallel ? project.path : start] : []);
                    expect(launch).toHaveBeenCalledTimes(ready && parallel ? 1 : 0);
                    expect(overview).toHaveBeenCalledTimes(ready && parallel ? 1 : 0);
                    expect(sentCalls.map(call => call.files)).toEqual(ready && !parallel ? [['clip.mp4']] : []);
                    if (ready) {
                        expect(f.write.mock.calls[0][1][0].bytes).toBe(f.clips[0].file);
                        if (parallel) expect(launch.mock.calls[0][0].files).toHaveLength(1);
                    } else {
                        expect(liveText.get()).toBe(text);
                        expect(useInputStore.getState().attachedFiles[0].file).toBe(f.clips[0].file);
                    }
                } finally {
                    probe.mockRestore(); launch.mockRestore(); overview.mockRestore();
                    act(() => { f.restore(); useProjectsStore.setState(projects, true); useDirectoryStore.setState(directoryState, true); });
                }
            });
        }
    }
});

describe('first Send belongs to the original No project visit', () => {
    const state = () => useSessionUIStore.getState();
    const show = (text: string, options?: Partial<ProbeProps>) => renderProbe({
        sessionPhase: 'idle', text, draft: state().newSessionDraft, directory: NEW_CHAT_DRAFT_DIRECTORY, ...options,
    });
    const selectChat = () => state().setNewSessionDraftTarget({ projectId: NEW_CHAT_DRAFT_DIRECTORY, directoryOverride: null });

    beforeEach(() => {
        state().openNewSessionDraft({ target: 'chat' });
        selectChat();
    });

    for (const wait of ['attachment', 'mention'] as const) {
        test(`waiting for ${wait} preparation cannot send after a project round trip without an intervening render`, async () => {
            const gate = deferred<void>();
            const initial = state().newSessionDraft;
            show('old @file.png', wait === 'mention' ? { mentionRead: gate.promise } : {
                waitForPendingAttachments: async () => { await gate.promise; return true; },
            });
            let pending!: Promise<void>;
            await act(async () => { pending = submission.handleSubmit(); });
            act(() => {
                state().setNewSessionDraftTarget({ projectId: 'project', directoryOverride: DIR });
                expect(state().newSessionDraft.target).toBe('project');
                selectChat();
                state().overrideNewSessionDraftTarget({ preparedChatDirectory: '/chats/return' });
            });
            const returned = state().newSessionDraft;
            expect(returned.draftId).toBe(initial.draftId);
            expect(returned.workDraftId).toBe(initial.workDraftId);
            show('new text');
            await act(async () => { gate.resolve(); await pending; });
            expect(sentCalls).toEqual([]);
            expect(liveText.get()).toBe('new text');
            expect(state().newSessionDraft).toBe(returned);
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls.map(call => call.content)).toEqual(['new text']);
        });
    }

    test('a snippet response cannot take over the returning draft or block its fresh Send', async () => {
        const { useSnippetsStore } = await import('@/stores/useSnippetsStore');
        const gate = deferred<string>();
        const expand = spyOn(useSnippetsStore.getState(), 'expandText').mockImplementationOnce(() => gate.promise);
        try {
            show('#review');
            let pending!: Promise<void>;
            await act(async () => { pending = submission.handleSubmit(); });
            expect(expand).toHaveBeenCalledTimes(1);
            state().setNewSessionDraftTarget({ projectId: 'project', directoryOverride: DIR });
            selectChat();
            show('fresh');
            await act(async () => { await submission.handleSubmit(); });
            await act(async () => { gate.resolve('stale'); await pending; });
            expect(sentCalls.map(call => call.content)).toEqual(['fresh']);
        } finally {
            gate.resolve('stale');
            expand.mockRestore();
        }
    });

    test('preparing a folder and reselecting No project during a mention still sends once', async () => {
        const gate = deferred<void>();
        show('review @file.png', { mentionRead: gate.promise });
        let pending!: Promise<void>;
        await act(async () => { pending = submission.handleSubmit(); });
        act(() => {
            state().overrideNewSessionDraftTarget({ preparedChatDirectory: '/chats/first' });
            selectChat();
        });
        show('review @file.png');
        await act(async () => { await submission.handleSubmit(); gate.resolve(); await pending; });
        expect(sentCalls.map(call => call.content)).toEqual(['review @file.png']);
    });
});

test('a confirmed missing session folder stops Send before the original video leaves the device', async () => {
    const f = heldVideoFixture(getChatDraftIdentityKey({ runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID }));
    try {
        renderProbe({ text: 'Watch [clip.mp4]', sessionPhase: 'idle', uploadTarget: 'video', missingFolder: true });
        await act(async () => { await submission.handleSubmit(); });
        expect(f.write).not.toHaveBeenCalled();
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('Watch [clip.mp4]');
    } finally { act(() => f.restore()); }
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

test('editing while uploading a video stops the next write and keeps the new caption', async () => {
    const key = getChatDraftIdentityKey({ runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID });
    const f = heldVideoFixture(key, ['first.mp4', 'second.mp4']);
    try {
        renderProbe({ text: 'Watch [first.mp4] [second.mp4]', sessionPhase: 'idle', uploadTarget: 'send' });
        f.write.mockImplementationOnce(async (_, [file]) => {
            liveText.set('new caption');
            return [{ filename: file.filename, path: `/repo/${file.filename}` }];
        });
        await act(async () => { await submission.handleSubmit(); });
        expect(f.write).toHaveBeenCalledTimes(1);
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('new caption');
        expect(useInputStore.getState().attachedFiles).toEqual(f.clips);
    } finally { act(() => f.restore()); }
});

for (const created of [true, false]) test(`first Send ownership: rejected project prompt returns comments with files and text, created=${created}`, async () => {
    const { DraftSendError } = await import('@/sync/session-ui-store');
    const comments = useInlineCommentDraftStore.getState();
    const input = useInputStore.getState();
    const initial = { directory: DIR, sessionKey: 'draft' };
    const confirmed = { directory: `${DIR}/app`, sessionKey: 'ses_confirmed_review' };
    const owner = created ? { runtimeKey: getRuntimeKey(), directory: confirmed.directory, sessionId: confirmed.sessionKey } : parallelOwner();
    const restored: Array<[ChatDraftIdentity | null, string]> = [];
    const text = 'Review [note.png]';
    const failed = deferred<void>();
    let settled: Promise<void> | undefined;
    try {
        comments.addDraft(initial, { source: 'file', fileLabel: 'test.ts', startLine: 1, endLine: 1, language: 'ts', code: 'x', text: 'original comment' });
        renderProbe({ draft: parallelDraft, text, sessionPhase: 'idle', commentTarget: initial, filesToSend: ['note.png'],
            restored: (target, value) => restored.push([target, value]),
            sendMessage: async () => {
                await failed.promise;
                throw new DraftSendError(confirmed.sessionKey, confirmed.directory, created, new Error('rejected'));
            },
        });
        await act(async () => { await submission.handleSubmit({ onDispatched: done => { settled = done; } }); });
        expect(settled).toBeDefined();
        expect(comments.getDrafts(initial)).toEqual([]);
        renderProbe({ sessionId: OTHER_ID, text: 'unrelated', sessionPhase: 'idle' });
        await act(async () => { failed.resolve(); await settled; });
        expect(restored).toEqual([[owner, text]]);
        expect(input.getAttachedFiles(owner).map(file => file.filename)).toEqual(['note.png']);
        const destination = created ? confirmed : initial;
        expect(comments.getDrafts(destination).map(c => [c.sessionKey, c.text])).toEqual([[destination.sessionKey, 'original comment']]);
        expect(comments.getDrafts(created ? initial : confirmed)).toEqual([]);
        expect(liveText.get()).toBe('unrelated');
    } finally {
        failed.resolve();
        await settled;
        useInputStore.setState(input, true);
        useInlineCommentDraftStore.setState(comments, true);
    }
});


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

    for (const kind of ['text', 'attachment', 'comment', 'combined'] as const) test(`a queued ${kind} row stays a prompt beside a live shell draft`, async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey({ runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID }));
        const row = queuedRow('q_1');
        const quote = createContextPart({ kind: 'file-quote', fileLabel: 'sample.ts', quote: 'let x = 1', text: 'Why?' });
        row.content = row.text = kind === 'text' || kind === 'combined' ? 'review this prompt' : '';
        if (kind === 'attachment' || kind === 'combined') row.attachments = [{
            id: 'row-note', filename: 'note.txt', size: 4, source: 'local', mimeType: 'text/plain',
            file: new File(['note'], 'note.txt'), dataUrl: 'data:text/plain;base64,bm90ZQ==',
        }];
        if (kind === 'comment' || kind === 'combined') row.context = [{ kind: 'context', ...quote }];
        const calls: Array<Parameters<NonNullable<ProbeProps['sendMessage']>>> = [];
        const live = 'keep [clip.mp4] in shell';
        try {
            renderProbe({ inputMode: 'shell', sessionPhase: 'idle', text: live, queuedMessages: [row], uploadTarget: 'video',
                sendMessage: async (...args) => { calls.push(args); } });
            await act(async () => { await submission.handleSubmit({ queuedOnly: true, queuedMessageId: row.id }); });
            expect(takenRows.has(row.id)).toBe(true);
            expect(calls).toHaveLength(1);
            const [content, provider, model, agent, attachments, , parts, , mode, options] = calls[0];
            expect([mode, content, provider, model, agent, options?.target?.sessionId]).toEqual(['normal', row.text, 'prov', 'mod', 'build', PARENT_ID]);
            expect(attachments).toEqual(row.attachments ?? []);
            expect(parts).toEqual(row.context ? [{ text: quote.text, metadata: quote.metadata, synthetic: true }] : undefined);
            expect(liveText.get()).toBe(live);
            expect(useInputStore.getState().attachedFiles).toEqual(fixture.clips);
            expect(fixture.write).not.toHaveBeenCalled();
        } finally { act(() => fixture.restore()); }
    });

    test('a mode switch during a queued take still sends the captured prompt once', async () => {
        const wait = deferred<void>();
        const row = queuedRow('queued-in-flight');
        const modes: Array<string | undefined> = [];
        const props: ProbeProps = { text: 'live', sessionPhase: 'idle', queuedMessages: [row], takeWait: wait.promise,
            sendMessage: async (...args) => { modes.push(args[8]); } };
        renderProbe({ ...props, inputMode: 'shell' });
        let pending!: Promise<void>;
        await act(async () => { pending = submission.handleSubmit({ queuedOnly: true, queuedMessageId: row.id }); });
        renderProbe({ ...props, inputMode: 'normal' });
        await act(async () => { wait.resolve(); await pending; });
        expect(modes).toEqual(['normal']);
        expect(liveText.get()).toBe('live');
    });

    test('switching to shell during a held-file save cancels Send and keeps the saved file for a deliberate retry', async () => {
        const fixture = heldVideoFixture(getChatDraftIdentityKey({ runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID }));
        const gate = deferred<void>();
        const probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4 });
        const props: ProbeProps = { text: 'watch [clip.mp4]', sessionPhase: 'idle', uploadTarget: 'video' };
        try {
            fixture.write.mockImplementationOnce(async () => { await gate.promise; return [{ filename: 'clip.mp4', path: '/saved/clip.mp4' }]; });
            renderProbe(props);
            let pending!: Promise<void>;
            await act(async () => { pending = submission.handleSubmit(); });
            expect(fixture.write).toHaveBeenCalledTimes(1);
            renderProbe({ ...props, inputMode: 'shell' });
            await act(async () => { gate.resolve(); await pending; });
            expect(sentCalls).toEqual([]);
            expect(queuedDrafts).toEqual([]);
            expect(liveText.get()).toBe(props.text);
            expect(useInputStore.getState().attachedFiles[0].agentPath).toBe('/saved/clip.mp4');
            renderProbe(props);
            await act(async () => { await submission.handleSubmit(); });
            expect(sentCalls.map(call => call.files)).toEqual([['clip.mp4']]);
            expect(fixture.write).toHaveBeenCalledTimes(1);
        } finally { probe.mockRestore(); act(() => fixture.restore()); }
    });

    test('a delayed mention read cannot send after entering shell mode', async () => {
        const wait = deferred<void>();
        const props: ProbeProps = { text: 'review @file.png', sessionPhase: 'idle', mentionRead: wait.promise };
        renderProbe(props);
        let pending!: Promise<void>;
        await act(async () => { pending = submission.handleSubmit(); });
        renderProbe({ ...props, inputMode: 'shell' });
        await act(async () => { wait.resolve(); await pending; });
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe(props.text);
    });

    beforeEach(() => {
        childStores.ensureChild(DIR, { bootstrap: false }).setState({
            session: [makeSession(PARENT_ID), makeSession(OTHER_ID)],
        });
    });

    for (const success of [true, false]) test(`switching chats during a first Send's pending prompt keeps links and tracker posts with the sent session: ${success ? 'accepted' : 'rejected'}`, async () => {
        const draft = { ...parallelDraft, draftId: success ? 375 : 376 };
        const projects = useProjectsStore.getState();
        const directory = useDirectoryStore.getState();
        const previous = opencodeClient.getDirectory();
        const reference: ComposerReference = { kind: 'tracker-item', provider: 'linear', identifier: 'ENG-3', title: 'Login', url: 'https://linear.app/x/issue/ENG-3', contextText: 'Login' };
        const committing = deferred<string>();
        const release = deferred<void>();
        const other = makeSession('ses_other_project', { directory: '/other', projectID: 'other' });
        const links = spyOn(sessionLinks, 'requestSessionLinksUpdate').mockResolvedValue({ outcome: 'updated', metadata: {} });
        const posts = spyOn(trackerStatus, 'postTrackerSessionStarted').mockResolvedValue(undefined);
        const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async params => {
            await params.beforeSend?.();
            committing.resolve(params.id);
            await release.promise;
            if (!success) throw new Error('prompt rejected');
            return params.messageId ?? 'msg_sent';
        });
        const mocks = [links, posts, send,
            spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home', chatsRoot: '/chats' }),
            spyOn(opencodeClient, 'createSession').mockImplementation(async params => makeSession(params?.id ?? 'unexpected')),
            spyOn(opencodeClient, 'getSession').mockImplementation(async id => id === other.id ? other : makeSession(id)),
        ];
        const selection = () => {
            const { currentSessionId, currentSessionDirectory } = useSessionUIStore.getState();
            return [currentSessionId, currentSessionDirectory];
        };
        let settled: Promise<void> | undefined;
        try {
            useProjectsStore.setState({ projects: [{ id: 'project', path: DIR }, { id: 'other', path: '/other' }] });
            childStores.ensureChild(other.directory, { bootstrap: false }).setState({ session: [other] });
            useSessionUIStore.setState({ newSessionDraft: draft, currentSessionId: null, currentSessionDirectory: null });
            setOptimisticRefs(() => {}, () => {});
            renderProbe({ draft, text: `Review ${reference.url}`, references: [reference],
                sessionPhase: 'idle', uploadTarget: 'video', sendMessage: originalSession.sendMessage });
            await act(async () => { await submission.handleSubmit({ onDispatched: done => { settled = done; } }); });
            expect(settled).toBeDefined();
            const minted = await Promise.race([committing.promise, settled]);
            if (!minted) throw new Error('First Send settled before dispatch');
            expect(selection()).toEqual([minted, DIR]);
            expect(links).not.toHaveBeenCalled();
            expect(posts).not.toHaveBeenCalled();
            await act(async () => useSessionUIStore.getState().setCurrentSession(other.id, other.directory));
            expect(selection()).toEqual([other.id, other.directory]);
            renderProbe({ sessionId: other.id, directory: other.directory, text: 'another draft', sessionPhase: 'idle' });
            await act(async () => { release.resolve(); await settled; });
            expect(selection()).toEqual([other.id, other.directory]);
            expect(liveText.get()).toBe('another draft');
            expect(send.mock.calls.map(([params]) => params.id)).toEqual([minted]);
            expect({
                links: links.mock.calls.map(([id, entries, linked, directory]) => [id, directory, linked, entries[0].id]),
                posts: posts.mock.calls.map(([, provider, args]) => [args.sessionId, provider, args.identifier]),
            }).toEqual(success ? {
                links: [[minted, DIR, true, 'linear:ENG-3']],
                posts: [[minted, 'linear', 'ENG-3']],
            } : { links: [], posts: [] });
        } finally {
            release.resolve();
            await settled;
            for (const mock of mocks) mock.mockRestore();
            opencodeClient.setDirectory(previous);
            useProjectsStore.setState(projects, true);
            useDirectoryStore.setState(directory, true);
        }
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
                input.selectAttachmentDraft(uploadTarget === 'parallel' ? parallelOwner() : { runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID });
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

    test('leaving and returning during intake cannot submit a replacement shell command', async () => {
        const intake = deferred<boolean>();
        renderProbe({ text: 'first', inputMode: 'shell', sessionPhase: 'idle', waitForPendingAttachments: () => intake.promise });
        let pending!: Promise<void>;
        await act(async () => { pending = submission.handleSubmit(); });
        renderProbe({ text: 'second', inputMode: 'shell', sessionPhase: 'idle', sessionId: OTHER_ID });
        renderProbe({ text: 'replacement', inputMode: 'shell', sessionPhase: 'idle' });
        await act(async () => { intake.resolve(true); await pending; });
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('replacement');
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

    test('a new Chat using the same attachment slot cannot inherit a waiting Send', async () => {
        const intake = deferred<boolean>();
        const draft: NewSessionDraftState = { draftId: 80, open: true, target: 'chat', parentID: null, directoryOverride: null };
        renderProbe({ text: 'old chat', sessionPhase: 'idle', draft, waitForPendingAttachments: () => intake.promise });
        let pending!: Promise<void>;
        await act(async () => { pending = submission.handleSubmit(); });
        renderProbe({ text: 'new chat', sessionPhase: 'idle', draft: { ...draft, draftId: 81 } });
        await act(async () => { intake.resolve(true); await pending; });
        expect(sentCalls).toEqual([]);
        expect(liveText.get()).toBe('new chat');
    });

    for (const startMode of ['normal', 'shell'] as const) for (const timing of ['before click', 'while starting', 'switch back', 'unchanged', 'new text', 'new target']) {
        test(`Start and Send from ${startMode} mode: ${timing}`, async () => {
            const space = stoppedSpace();
            const identity = { runtimeKey: getRuntimeKey(), directory: DIR, sessionId: PARENT_ID };
            const fixture = heldVideoFixture(getChatDraftIdentityKey(identity));
            const probe = spyOn(metadata, 'probeVideoMetadata').mockResolvedValue({ sizeBytes: 4 });
            const errorToast = spyOn(toast, 'error').mockReturnValue('toast');
            const start = spyOn(spaceRepair, 'runSpaceAction').mockResolvedValue(undefined);
            try {
                useSpacesStore.setState({ journey: new Map([[SPACE_ID, space]]) });
                const calls: Array<Parameters<NonNullable<ProbeProps['sendMessage']>>> = [];
                const props: ProbeProps = { text: 'keep [clip.mp4]', inputMode: startMode, uploadTarget: 'video', sessionPhase: 'idle',
                    sendMessage: async (...args) => { calls.push(args); },
                    spaceTarget: { requestId: null, directory: space.directory } };
                const changeMode = () => renderProbe({ ...props, inputMode: startMode === 'normal' ? 'shell' : 'normal' });
                renderProbe(props);
                await act(async () => { await submission.handleSubmit(); });
                expect(fixture.write).not.toHaveBeenCalled();
                if (timing === 'before click') changeMode();
                startAndSend(errorToast.mock.calls[0]?.[1]?.action);
                if (timing === 'while starting' || timing === 'switch back') changeMode();
                if (timing === 'switch back') renderProbe(props);
                if (timing === 'new text') liveText.set('do not submit this');
                if (timing === 'new target') renderProbe({ ...props, spaceTarget: null });
                await act(async () => {
                    useSpacesStore.setState({ journey: new Map<string, SpaceEntry>([[SPACE_ID, { ...space, state: 'running' }]]) });
                    useSpacesStore.getState().noteAction(SPACE_ID, null);
                });
                await finishResumedSends();
                expect(queuedDrafts).toEqual([]);
                expect(start).toHaveBeenCalledTimes(timing === 'before click' ? 0 : 1);
                if (timing === 'unchanged') {
                    expect(calls.map(args => [args[0], args[8]])).toEqual([[props.text, startMode]]);
                    expect(fixture.write).toHaveBeenCalledTimes(startMode === 'normal' ? 1 : 0);
                    expect(calls[0][4]?.map(file => file.filename)).toEqual(startMode === 'normal' ? ['clip.mp4'] : []);
                } else {
                    expect(calls).toEqual([]);
                    expect(liveText.get()).toBe(timing === 'new text' ? 'do not submit this' : props.text);
                    expect(fixture.write).not.toHaveBeenCalled();
                    expect(useInputStore.getState().attachedFiles).toEqual(fixture.clips);
                }
            } finally { start.mockRestore(); errorToast.mockRestore(); probe.mockRestore(); act(() => fixture.restore()); }
        });
    }

    test('a Start and Send that becomes ready during intake keeps its text beside what was typed', async () => {
        const space = stoppedSpace();
        const directory = space.directory;
        const errorToast = spyOn(toast, 'error').mockImplementation(() => 'toast');
        try {
            useSpacesStore.setState({ journey: new Map([[SPACE_ID, space]]) });
            const shown: ProbeProps = { text: '', sessionPhase: 'idle', spaceTarget: { requestId: null, directory } };
            renderProbe(shown);
            await act(async () => { await submission.handleSubmit({ presetText: 'held starter' }); });

            startAndSend(errorToast.mock.calls[0]?.[1]?.action);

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
