import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';

import type { TrackerAPI, TrackerDescriptor, TrackerItem } from '@/lib/api/types';
import { createChatDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { createComposerText } from '../state/composerText';
import { toContextReference } from '../composerReferences';
import { buildOutgoingMessage } from '../submit/buildOutgoingMessage';

const dom = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const originalFetch = globalThis.fetch;
globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), globalThis.fetch);

const { createRoot } = await import('react-dom/client');
const { toast } = await import('sonner');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../../../browser/src/api');
const { themes } = await import('@/lib/theme/themes');
const { unknownTrackerDescriptor } = await import('@/lib/trackers/descriptor');
const { linearLikeTrackerDescriptor } = await import('@/lib/trackers/descriptor.fixture');
const { useTrackerRegistry } = await import('@/lib/trackers/registry');
const { useTrackerAuthStore } = await import('@/stores/useTrackerAuthStore');
const { useLinkedReferenceDrafts } = await import('../linkedReferenceDrafts');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useComposerLanguage } = await import('./useComposerLanguage');

const SITE_A = 'https://a.example.com';
const SITE_B = 'https://b.example.com';
const URL_A = `${SITE_A}/browse/PROJ-1`;
const URL_B = `${SITE_B}/browse/OPS-2`;

const jiraDescriptor = (sites: readonly string[]): TrackerDescriptor => {
    const base = unknownTrackerDescriptor('ext-jira');
    return {
        ...base,
        name: 'Jira',
        authMethods: ['token'],
        capabilities: { ...base.capabilities, multipleAccounts: true },
        identifierPattern: '^[A-Z][A-Z0-9]+-\\d+$',
        urlPatterns: sites.map((site) => ({
            host: new URL(site).hostname,
            origin: site,
            path: '^/browse/([A-Z][A-Z0-9]+-\\d+)(?:[/?#]|$)',
        })),
    };
};

const buildJiraItem = (identifier: string, site: string): TrackerItem => ({
    provider: 'ext-jira',
    id: identifier,
    identifier,
    title: `Summary ${identifier}`,
    url: `${site}/browse/${identifier}`,
    instance: site,
    state: { id: 'open', name: 'To Do', category: 'todo' },
    assignee: null,
    container: { id: 'proj', key: 'PROJ', name: 'Project' },
    priority: 'none',
    labels: [],
    description: `Confidential body for ${identifier}`,
    comments: [],
});

const unreachable = () => Promise.reject(new Error('not used in this test'));

const createTrackersStub = (
    providersImpl: TrackerAPI['providers'],
    getImpl: TrackerAPI['get'],
): TrackerAPI => ({
    providers: providersImpl,
    authStatus: unreachable,
    authStart: unreachable,
    authCancel: unreachable,
    authConnectToken: unreachable,
    authSaveOAuthClient: unreachable,
    authDisconnect: unreachable,
    authActivate: unreachable,
    list: unreachable,
    refreshListReads: unreachable,
    refreshItemReads: unreachable,
    get: getImpl,
    states: unreachable,
    savedFilters: unreachable,
    updateState: unreachable,
    commentCreate: unreachable,
    mappingGet: unreachable,
    mappingSet: unreachable,
    sessionStatusPost: unreachable,
    preferencesGet: unreachable,
    preferencesSet: unreachable,
});

const lightTheme = themes[0]!;

describe('composer pasted tracker link chips after account disconnect', () => {
    let container: HTMLDivElement;
    let root: Root;
    let errorSpy: ReturnType<typeof spyOn<typeof toast, 'error'>>;

    beforeEach(() => {
        globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), originalFetch);
        useTrackerAuthStore.getState().resetForRuntimeSwitch();
        useLinkedReferenceDrafts.setState({ drafts: new Map() });
        errorSpy = spyOn(toast, 'error').mockImplementation(() => 'error-toast');
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        errorSpy.mockRestore();
        await act(async () => root.unmount());
        container.remove();
        globalThis.fetch = originalFetch;
    });

    test('disconnecting Site A drops Site A pasted chip and outgoing context immediately and on new-chat re-paste while keeping Site B intact', async () => {
        const accountA = { id: `${SITE_A}:u-a`, name: 'Alice A', instance: SITE_A, current: false, status: 'valid' as const };
        const accountB = { id: `${SITE_B}:u-b`, name: 'Bob B', instance: SITE_B, current: true, status: 'valid' as const };
        let activeSites = [SITE_A, SITE_B];
        let siteAGetCalls = 0;
        let siteBGetCalls = 0;

        const trackers = createTrackersStub(
            async () => [jiraDescriptor(activeSites)],
            async (_provider, itemId, instance) => {
                if (instance === SITE_A) {
                    siteAGetCalls += 1;
                    if (!activeSites.includes(SITE_A)) {
                        throw new Error(`Jira has no usable account on ${SITE_A}; connect one on that server first.`);
                    }
                    return { connected: true, item: buildJiraItem(itemId, SITE_A) };
                }
                if (instance === SITE_B) {
                    siteBGetCalls += 1;
                    return { connected: true, item: buildJiraItem(itemId, SITE_B) };
                }
                throw new Error(`Unexpected site ${String(instance)}`);
            },
        );

        await useTrackerRegistry.getState().refresh(trackers);
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountB,
            accounts: [accountA, accountB],
        });

        const runtimeKey = getRuntimeKey();
        const sessionOneDraft = createChatDraftIdentity(runtimeKey, '/repo', 'ses_one')!;
        const newChatDraft = createChatDraftIdentity(runtimeKey, '/repo', null)!;
        const composerText = createComposerText(`Investigate ${URL_A} and ${URL_B}`);
        const confirmedMentionsRef = { current: new Set<string>() };
        const composerRef = { current: null };
        const pendingPastedAttachmentFilenamesRef = { current: new Set<string>() };
        const largeTextPasteScopeRef = { current: 'scope-1' };
        const apis = createWebAPIs();

        let latestLanguage: ReturnType<typeof useComposerLanguage> | null = null;

        function Probe(props: { sessionId: string | null; draftIdentity: ChatDraftIdentity }) {
            latestLanguage = useComposerLanguage({
                selection: { agents: [] },
                sessionScope: {
                    activeRuntimeKey: runtimeKey,
                    currentDirectory: '/repo',
                    snippetDirectory: '/repo',
                    currentSessionId: props.sessionId,
                    newSessionDraftOpen: props.sessionId === null,
                    newSessionDraft: useSessionUIStore.getState().newSessionDraft,
                    attachedFiles: [],
                    chatDraftIdentity: props.draftIdentity,
                    currentSessionDirectoryForSync: '/repo',
                    inputMode: 'normal',
                },
                column: { columnPinned: false },
                i18n: { t: (key) => key },
                draftText: { composerText, confirmedMentionsRef },
                editorState: { composerRef },
                attachmentWork: { pendingPastedAttachmentFilenamesRef },
                preferences: { isMobile: false, currentTheme: lightTheme },
                largePasteScope: { largeTextPasteScopeRef },
            });
            return null;
        }

        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <Probe sessionId="ses_one" draftIdentity={sessionOneDraft} />
                </RuntimeAPIContext.Provider>,
            );
        });

        const promptBoth = `Investigate ${URL_A} and ${URL_B}`;
        await act(async () => {
            await latestLanguage!.readPastedReferenceLinks(promptBoth);
        });

        expect(siteAGetCalls).toBe(1);
        expect(siteBGetCalls).toBe(1);
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(URL_A)).toBe(true);
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(URL_B)).toBe(true);
        expect(latestLanguage!.referenceLinksIn(promptBoth).map((ref) => (ref.kind === 'tracker-item' ? ref.identifier : ''))).toEqual([
            'PROJ-1',
            'OPS-2',
        ]);

        activeSites = [SITE_B];
        await act(async () => {
            await useTrackerRegistry.getState().refresh(trackers);
            useTrackerAuthStore.getState().setStatus('ext-jira', {
                connected: true,
                account: accountB,
                accounts: [accountB],
            });
        });

        expect(latestLanguage!.languageContext.referenceLinkChips?.has(URL_A)).toBe(false);
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(URL_B)).toBe(true);
        expect(latestLanguage!.referenceLinksIn(promptBoth).map((ref) => (ref.kind === 'tracker-item' ? ref.identifier : ''))).toEqual([
            'OPS-2',
        ]);

        composerText.set(`Follow up on ${URL_A} and ${URL_B}`);
        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <Probe sessionId={null} draftIdentity={newChatDraft} />
                </RuntimeAPIContext.Provider>,
            );
        });

        await act(async () => {
            await latestLanguage!.readPastedReferenceLinks(`Follow up on ${URL_A}`);
        });

        expect(siteAGetCalls).toBe(1);
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(URL_A)).toBe(false);
        expect(latestLanguage!.referenceLinksIn(`Follow up on ${URL_A}`)).toEqual([]);

        const outgoingOnlyA = buildOutgoingMessage({
            queued: [],
            composerText: `Follow up on ${URL_A}`,
            composerAttachments: [],
            inlineComments: [],
            synthetic: [],
            references: latestLanguage!.referenceLinksIn(`Follow up on ${URL_A}`).map(toContextReference),
        }, {
            parseAgentMention: (text) => ({ text }),
            extractFileMentions: (text) => ({ text, attachments: [] }),
            sanitizeAttachments: (files) => [...(files ?? [])],
            collectSkillNames: () => [],
        });
        expect(outgoingOnlyA.additionalParts).toEqual([]);

        const outgoingWithB = buildOutgoingMessage({
            queued: [],
            composerText: `Follow up on ${URL_A} and ${URL_B}`,
            composerAttachments: [],
            inlineComments: [],
            synthetic: [],
            references: latestLanguage!.referenceLinksIn(`Follow up on ${URL_A} and ${URL_B}`).map(toContextReference),
        }, {
            parseAgentMention: (text) => ({ text }),
            extractFileMentions: (text) => ({ text, attachments: [] }),
            sanitizeAttachments: (files) => [...(files ?? [])],
            collectSkillNames: () => [],
        });
        expect(outgoingWithB.additionalParts).toHaveLength(1);
        expect(outgoingWithB.additionalParts[0]?.text).toContain('OPS-2');
        expect(outgoingWithB.additionalParts[0]?.text).not.toContain('PROJ-1');
    });

    test('a rejected paste re-resolution clears any previously resolved chip for that URL instead of keeping stale context', async () => {
        const accountA = { id: `${SITE_A}:u-a`, name: 'Alice A', instance: SITE_A, current: true, status: 'valid' as const };
        const urlA2 = `${SITE_A}/browse/PROJ-9`;
        let failResolution = false;

        const trackers = createTrackersStub(
            async () => [jiraDescriptor([SITE_A])],
            async (_provider, itemId) => {
                if (failResolution) {
                    throw new Error(`Jira has no usable account on ${SITE_A}; connect one on that server first.`);
                }
                return { connected: true, item: buildJiraItem(itemId, SITE_A) };
            },
        );

        await useTrackerRegistry.getState().refresh(trackers);
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountA,
            accounts: [accountA],
        });

        const runtimeKey = getRuntimeKey();
        const draft = createChatDraftIdentity(runtimeKey, '/repo', 'ses_reject')!;
        const composerText = createComposerText(urlA2);
        const confirmedMentionsRef = { current: new Set<string>() };
        const composerRef = { current: null };
        const pendingPastedAttachmentFilenamesRef = { current: new Set<string>() };
        const largeTextPasteScopeRef = { current: 'scope-2' };
        const apis = createWebAPIs();

        let latestLanguage: ReturnType<typeof useComposerLanguage> | null = null;

        function Probe() {
            latestLanguage = useComposerLanguage({
                selection: { agents: [] },
                sessionScope: {
                    activeRuntimeKey: runtimeKey,
                    currentDirectory: '/repo',
                    snippetDirectory: '/repo',
                    currentSessionId: 'ses_reject',
                    newSessionDraftOpen: false,
                    newSessionDraft: useSessionUIStore.getState().newSessionDraft,
                    attachedFiles: [],
                    chatDraftIdentity: draft,
                    currentSessionDirectoryForSync: '/repo',
                    inputMode: 'normal',
                },
                column: { columnPinned: false },
                i18n: { t: (key) => key },
                draftText: { composerText, confirmedMentionsRef },
                editorState: { composerRef },
                attachmentWork: { pendingPastedAttachmentFilenamesRef },
                preferences: { isMobile: false, currentTheme: lightTheme },
                largePasteScope: { largeTextPasteScopeRef },
            });
            return null;
        }

        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <Probe />
                </RuntimeAPIContext.Provider>,
            );
        });

        await act(async () => {
            await latestLanguage!.readPastedReferenceLinks(urlA2);
        });
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(urlA2)).toBe(true);
        expect(latestLanguage!.referenceLinksIn(urlA2)).toHaveLength(1);

        failResolution = true;
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: { ...accountA, id: `${SITE_A}:u-rotated` },
            accounts: [{ ...accountA, id: `${SITE_A}:u-rotated` }],
        });

        await act(async () => {
            await latestLanguage!.readPastedReferenceLinks(urlA2);
        });

        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(urlA2)).toBe(false);
        expect(latestLanguage!.referenceLinksIn(urlA2)).toEqual([]);
    });

    test('an in-flight paste read that settles after its tracker site disconnects does not populate stale chips or context', async () => {
        const accountA = { id: `${SITE_A}:u-a`, name: 'Alice A', instance: SITE_A, current: true, status: 'valid' as const };
        const urlLate = `${SITE_A}/browse/PROJ-77`;
        let finishRead!: (value: { connected: true; item: TrackerItem }) => void;

        const trackers = createTrackersStub(
            async () => [jiraDescriptor([SITE_A])],
            () => new Promise((resolve) => { finishRead = resolve; }),
        );

        await useTrackerRegistry.getState().refresh(trackers);
        useTrackerAuthStore.getState().setStatus('ext-jira', {
            connected: true,
            account: accountA,
            accounts: [accountA],
        });

        const runtimeKey = getRuntimeKey();
        const draft = createChatDraftIdentity(runtimeKey, '/repo', 'ses_inflight')!;
        const composerText = createComposerText(urlLate);
        const confirmedMentionsRef = { current: new Set<string>() };
        const composerRef = { current: null };
        const pendingPastedAttachmentFilenamesRef = { current: new Set<string>() };
        const largeTextPasteScopeRef = { current: 'scope-3' };
        const apis = createWebAPIs();

        let latestLanguage: ReturnType<typeof useComposerLanguage> | null = null;

        function Probe() {
            latestLanguage = useComposerLanguage({
                selection: { agents: [] },
                sessionScope: {
                    activeRuntimeKey: runtimeKey,
                    currentDirectory: '/repo',
                    snippetDirectory: '/repo',
                    currentSessionId: 'ses_inflight',
                    newSessionDraftOpen: false,
                    newSessionDraft: useSessionUIStore.getState().newSessionDraft,
                    attachedFiles: [],
                    chatDraftIdentity: draft,
                    currentSessionDirectoryForSync: '/repo',
                    inputMode: 'normal',
                },
                column: { columnPinned: false },
                i18n: { t: (key) => key },
                draftText: { composerText, confirmedMentionsRef },
                editorState: { composerRef },
                attachmentWork: { pendingPastedAttachmentFilenamesRef },
                preferences: { isMobile: false, currentTheme: lightTheme },
                largePasteScope: { largeTextPasteScopeRef },
            });
            return null;
        }

        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <Probe />
                </RuntimeAPIContext.Provider>,
            );
        });

        let pendingPaste!: Promise<void>;
        await act(async () => {
            pendingPaste = latestLanguage!.readPastedReferenceLinks(urlLate);
            await Promise.resolve();
        });

        await act(async () => {
            useTrackerAuthStore.getState().setStatus('ext-jira', { connected: false });
        });

        await act(async () => {
            finishRead({ connected: true, item: buildJiraItem('PROJ-77', SITE_A) });
            await pendingPaste;
        });

        expect(latestLanguage!.languageContext.referenceLinkChips?.has(urlLate)).toBe(false);
        expect(latestLanguage!.referenceLinksIn(urlLate)).toEqual([]);
    });

    test('a read started on a removed workspace stays text even when another workspace is current by the time it settles', async () => {
        const workspaceA = { id: 'ws-a', name: 'Workspace A', current: true };
        const workspaceB = { id: 'ws-b', name: 'Workspace B', current: true };
        const url = 'https://linear.app/acme/issue/ENG-12';
        const item: TrackerItem = { ...buildJiraItem('ENG-12', ''), provider: 'linear', url };
        delete item.instance;
        const answers: Array<(title: string) => void> = [];
        const trackers = createTrackersStub(
            async () => [linearLikeTrackerDescriptor()],
            () => new Promise((resolve) => { answers.push((title) => resolve({ connected: true, item: { ...item, title } })); }),
        );
        await useTrackerRegistry.getState().refresh(trackers);
        useTrackerAuthStore.getState().setStatus('linear', { connected: true, account: workspaceA, accounts: [workspaceA] });

        const runtimeKey = getRuntimeKey();
        const draft = createChatDraftIdentity(runtimeKey, '/repo', 'ses_workspace')!;
        const composerText = createComposerText(url);
        const confirmedMentionsRef = { current: new Set<string>() };
        const composerRef = { current: null };
        const pendingPastedAttachmentFilenamesRef = { current: new Set<string>() };
        const largeTextPasteScopeRef = { current: 'scope-4' };
        const apis = createWebAPIs();
        let latestLanguage: ReturnType<typeof useComposerLanguage> | null = null;

        function Probe() {
            latestLanguage = useComposerLanguage({
                selection: { agents: [] },
                sessionScope: {
                    activeRuntimeKey: runtimeKey,
                    currentDirectory: '/repo',
                    snippetDirectory: '/repo',
                    currentSessionId: 'ses_workspace',
                    newSessionDraftOpen: false,
                    newSessionDraft: useSessionUIStore.getState().newSessionDraft,
                    attachedFiles: [],
                    chatDraftIdentity: draft,
                    currentSessionDirectoryForSync: '/repo',
                    inputMode: 'normal',
                },
                column: { columnPinned: false },
                i18n: { t: (key) => key },
                draftText: { composerText, confirmedMentionsRef },
                editorState: { composerRef },
                attachmentWork: { pendingPastedAttachmentFilenamesRef },
                preferences: { isMobile: false, currentTheme: lightTheme },
                largePasteScope: { largeTextPasteScopeRef },
            });
            return null;
        }
        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={{ ...apis, trackers }}>
                    <Probe />
                </RuntimeAPIContext.Provider>,
            );
        });

        let readOnA!: Promise<void>;
        await act(async () => { readOnA = latestLanguage!.readPastedReferenceLinks(url); });
        await act(async () => {
            useTrackerAuthStore.getState().setStatus('linear', { connected: true, account: workspaceB, accounts: [workspaceB] });
        });
        await act(async () => { answers[0]('From A'); await readOnA; });
        expect(latestLanguage!.languageContext.referenceLinkChips?.has(url)).toBe(false);
        expect(latestLanguage!.referenceLinksIn(url)).toEqual([]);

        let readOnB!: Promise<void>;
        await act(async () => { readOnB = latestLanguage!.readPastedReferenceLinks(url); });
        await act(async () => { answers[1]('From B'); await readOnB; });
        expect(latestLanguage!.referenceLinksIn(url)).toMatchObject([{ kind: 'tracker-item', title: 'From B' }]);
    });
});
