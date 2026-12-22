import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { SyncEvent } from '@/lib/opencode/events';
import type { JsonValue, Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { ChildStoreManager } from '../child-store';
import { setActionRefs } from '../session-actions';
import { createEventRoutingIndex, handleEvent, useLeadSessionSelector } from '../sync-context';
import { classifyStreamPayload } from '../event-pipeline';
import { seedDirectorySessions } from '../session-records';
import { flushPendingSessionWrites, forgetDirCache } from '../persist-cache';
import { SyncRuntimeContext, type SyncRuntime } from '../sync-runtime-context';
import { SessionMessageLoader } from '../session-message-loader';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { LeadDigestRow } from '@/components/chat/column/LeadDigestRow';
import { I18nProvider } from '@/lib/i18n';
import { refreshSessionRecord, useSessionRecordDemand, useSessionRecordRefresh } from '../use-sync';

const DIRECTORY = '/repo';
const SESSION_ID = 'ses_record';

type RecordCall = { sessionID: string; directory?: string };
type Refresh = (sessionID: string, directory?: string) => Promise<void>;

const DOM_GLOBAL_NAMES = [
    'window',
    'document',
    'navigator',
    'Node',
    'Element',
    'HTMLElement',
    'IS_REACT_ACT_ENVIRONMENT',
] as const;

const installDom = () => {
    const window = new Window({ url: 'http://localhost' });
    const previous = DOM_GLOBAL_NAMES.map(
        (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
    );
    const values = {
        window,
        document: window.document,
        navigator: window.navigator,
        Node: window.Node,
        Element: window.Element,
        HTMLElement: window.HTMLElement,
        IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const name of DOM_GLOBAL_NAMES) {
        Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
    }
    return {
        window,
        restore: () => {
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
        },
    };
};

describe('useSessionRecordRefresh', () => {
    let dom: Window;
    let restoreDom: () => void;
    let root: Root;
    let calls: RecordCall[];

    const refresh: Refresh = async (sessionID, directory) => {
        calls.push({ sessionID, directory });
    };

    type View = {
        sessionID?: string | null;
        contextSourcesShown?: boolean;
        ownsRecordRefresh?: boolean;
        hasSnapshot?: boolean;
    };

    const Harness = ({ sessionID = SESSION_ID, contextSourcesShown = true, ownsRecordRefresh = true, hasSnapshot = true }: View) => {
        useSessionRecordDemand(sessionID, contextSourcesShown);
        useSessionRecordRefresh({ sessionID, directory: DIRECTORY, ownsRecordRefresh, hasRenderableSnapshot: hasSnapshot }, refresh);
        return null;
    };

    const render = async (view: View = {}) => {
        await act(async () => {
            root.render(<Harness {...view} />);
        });
    };

    const read = { sessionID: SESSION_ID, directory: DIRECTORY };

    beforeEach(() => {
        calls = [];
        const installed = installDom();
        dom = installed.window;
        restoreDom = installed.restore;
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        restoreDom();
        await dom.happyDOM.close();
    });

    test('reads a warm session once when its Context sources are shown', async () => {
        await render();
        await render();

        expect(calls).toEqual([read]);
    });

    test('does not read while Context sources are hidden, and reads once they are shown', async () => {
        await render({ contextSourcesShown: false });
        expect(calls).toEqual([]);

        await render();
        expect(calls).toEqual([read]);
    });

    test('a column that does not show Work Status, or is inactive, does not read', async () => {
        await render({ ownsRecordRefresh: false });

        expect(calls).toEqual([]);
    });

    test('a cold open leaves the record to the session load, also once the snapshot becomes renderable', async () => {
        await render({ hasSnapshot: false });
        await render();

        expect(calls).toEqual([]);
    });

    test('leaving for a draft and coming back reads the session again', async () => {
        await render();
        await render({ sessionID: null });
        await render();

        expect(calls).toEqual([read, read]);
    });

    test('hiding Context sources ends the visit, so showing them again reads again', async () => {
        await render();
        await render({ contextSourcesShown: false });
        await render();

        expect(calls).toEqual([read, read]);
    });
});

describe('refreshSessionRecord', () => {
    const cleanups: Array<() => void> = [];
    let run = 0;

    afterEach(() => {
        for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    });

    const links = (ids: string[]) => ({ openchamber: { linked_issues: ids } });

    const record = (directory: string, ids: string[]): Session => ({
        id: SESSION_ID,
        projectID: 'prj_1',
        directory,
        title: 'Linked',
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 1 },
        metadata: links(ids),
    });

    const setup = (ids: string[]) => {
        run += 1;
        const directory = `/record-refresh-${run}`;
        const childStores = new ChildStoreManager();
        const store = childStores.ensureChild(directory, { bootstrap: false });
        store.setState({ session: [record(directory, ids)], sessionTotal: 1 });
        setActionRefs(childStores, () => directory);
        const routingIndex = createEventRoutingIndex();
        const unscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockRejectedValue(new Error('not found'));
        cleanups.push(() => {
            unscoped.mockRestore();
            childStores.disposeAll();
        });
        const receive = (event: SyncEvent) => handleEvent(directory, event, childStores, routingIndex, getRuntimeKey());
        const start = () => refreshSessionRecord({ childStores, sessionID: SESSION_ID, directory, runtimeKey: getRuntimeKey() });
        return { directory, store, receive, start };
    };

    const holdGetSession = () => {
        let resolve: (session: Session) => void = () => undefined;
        let reject: (error: Error) => void = () => undefined;
        const response = new Promise<Session>((res, rej) => {
            resolve = res;
            reject = rej;
        });
        const getSession = spyOn(opencodeClient, 'getSession').mockImplementation(() => response);
        cleanups.push(() => getSession.mockRestore());
        return { getSession, resolve, reject };
    };

    test('replaces a stale record with the server copy', async () => {
        const { directory, store, start } = setup(['#1']);
        const transport = holdGetSession();

        const done = start();
        transport.resolve(record(directory, ['#1', '#2']));
        await done;

        expect(transport.getSession).toHaveBeenCalledTimes(1);
        expect(store.getState().session[0]?.metadata).toEqual(links(['#1', '#2']));
    });

    test('keeps a newer link that a live event applied while the read was in flight', async () => {
        const { directory, store, receive, start } = setup(['#1']);
        const transport = holdGetSession();

        const done = start();
        for (let tick = 0; tick < 20 && transport.getSession.mock.calls.length === 0; tick += 1) await Promise.resolve();
        expect(transport.getSession).toHaveBeenCalledTimes(1);
        receive({
            type: 'session.patched',
            properties: { sessionID: SESSION_ID, patch: { metadata: links(['#1', '#3']) } },
        });
        transport.resolve(record(directory, ['#1']));
        await done;

        expect(store.getState().session[0]?.metadata).toEqual(links(['#1', '#3']));
    });

    const waitForRead = async (transport: ReturnType<typeof holdGetSession>) => {
        for (let tick = 0; tick < 20 && transport.getSession.mock.calls.length === 0; tick += 1) await Promise.resolve();
        expect(transport.getSession).toHaveBeenCalledTimes(1);
    };

    test('takes the fetched link when only usage changed while the read was in flight', async () => {
        const { directory, store, receive, start } = setup(['#1']);
        const transport = holdGetSession();

        const done = start();
        await waitForRead(transport);
        receive({
            type: 'session.patched',
            properties: { sessionID: SESSION_ID, patch: { cost: 5, time: { created: 1, updated: 9 } } },
        });
        transport.resolve(record(directory, ['#1', '#2']));
        await done;

        const shown = store.getState().session[0];
        expect(shown?.metadata).toEqual(links(['#1', '#2']));
        expect(shown?.cost).toBe(5);
        expect(shown?.time.updated).toBe(9);
    });

    test('keeps a local unlink written without a stream event while the read was in flight', async () => {
        const { directory, store, start } = setup(['#1', '#2']);
        const transport = holdGetSession();

        const done = start();
        await waitForRead(transport);
        store.setState({ session: [record(directory, ['#1'])] });
        transport.resolve(record(directory, ['#1', '#2']));
        await done;

        expect(store.getState().session[0]?.metadata).toEqual(links(['#1']));
    });

    test('leaves an archived session to its archive event, which still removes it', async () => {
        const { directory, store, receive, start } = setup(['#1']);
        const transport = holdGetSession();
        const before = store.getState().session;

        const done = start();
        transport.resolve({ ...record(directory, ['#1']), time: { created: 1, updated: 2, archived: 2 } });
        await done;
        expect(store.getState().session).toBe(before);

        receive({
            type: 'session.patched',
            properties: { sessionID: SESSION_ID, patch: { time: { created: 1, updated: 2, archived: 2 } } },
        });
        expect(store.getState().session).toEqual([]);
        expect(store.getState().sessionTotal).toBe(0);
    });

    test('does not read a session the store holds no record for, such as one still being created', async () => {
        const { store, start } = setup(['#1']);
        store.setState({ session: [], sessionTotal: 0 });
        const transport = holdGetSession();

        await start();

        expect(transport.getSession).not.toHaveBeenCalled();
    });

    test('a failed read leaves the shown record alone', async () => {
        const { store, start } = setup(['#1']);
        const transport = holdGetSession();
        const before = store.getState().session;

        const done = start();
        transport.reject(new Error('not found'));
        await done;

        expect(store.getState().session).toBe(before);
    });
});

describe('directory store metadata reconciliation and global fallback (#8558)', () => {
    const PROJECT_A = '/repo/project-a';
    const PROJECT_B = '/repo/project-b';

    const makeSession = (id: string, directory: string, summary: string, updated = 10): Session => ({
        id,
        projectID: 'proj',
        directory,
        title: id,
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated },
        metadata: { summary },
    });

    let restoreDom: () => void;
    let root: Root;
    let childStores: ChildStoreManager;

    beforeEach(() => {
        const installed = installDom();
        Object.defineProperty(globalThis, 'localStorage', {
            value: installed.window.localStorage,
            configurable: true,
            writable: true,
        });
        restoreDom = installed.restore;
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
        childStores = new ChildStoreManager({ seedSessions: seedDirectorySessions });
        useGlobalSessionsStore.getState().resetForRuntimeSwitch();
        forgetDirCache(PROJECT_A);
        forgetDirCache(PROJECT_B);
    });

    afterEach(() => {
        act(() => root.unmount());
        childStores.disposeAll();
        forgetDirCache(PROJECT_A);
        forgetDirCache(PROJECT_B);
        useGlobalSessionsStore.getState().resetForRuntimeSwitch();
        Reflect.deleteProperty(globalThis, 'localStorage');
        restoreDom();
    });

    const createRuntime = (): SyncRuntime => {
        const sdk = opencodeClient.getSdkClient();
        const runtimeKey = getRuntimeKey();
        return {
            childStores,
            messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
            runtimeKey,
            sdk,
            currentDirectory: { get: () => PROJECT_A, subscribe: () => () => undefined },
        };
    };

    test('re-opening an evicted directory reconciles stale persisted metadata and archived entries against live global state', async () => {
        const staleLead = makeSession('ses_lead', PROJECT_A, 'old digest', 10);
        const archivedPeer = makeSession('ses_archived', PROJECT_A, 'peer', 10);

        useGlobalSessionsStore.getState().applySnapshot([staleLead, archivedPeer], [], 'ready');
        const initialStore = childStores.ensureChild(PROJECT_A, { bootstrap: false });
        initialStore.setState({ session: [archivedPeer, staleLead], sessionTotal: 2, sessionListSource: 'authoritative' });
        flushPendingSessionWrites();
        childStores.disposeAll();
        expect(childStores.getChild(PROJECT_A)).toBeUndefined();

        const routingIndex = createEventRoutingIndex();
        handleEvent(
            'global',
            {
                type: 'session.patched',
                properties: {
                    sessionID: 'ses_lead',
                    patch: { metadata: { summary: 'fresh digest' } },
                },
            },
            childStores,
            routingIndex,
            getRuntimeKey(),
        );
        handleEvent(
            'global',
            {
                type: 'session.patched',
                properties: {
                    sessionID: 'ses_archived',
                    patch: { time: { created: 1, updated: 12, archived: 12 } },
                },
            },
            childStores,
            routingIndex,
            getRuntimeKey(),
        );
        expect(childStores.getChild(PROJECT_A)).toBeUndefined();

        let observedSummary: JsonValue | null = null;
        const Probe = () => {
            const metadata = useLeadSessionSelector('ses_lead', PROJECT_A, (session) => session?.metadata);
            observedSummary = metadata?.summary ?? null;
            return null;
        };

        const runtime = createRuntime();
        await act(async () => {
            root.render(
                <SyncRuntimeContext.Provider value={runtime}>
                    <Probe />
                </SyncRuntimeContext.Provider>,
            );
        });

        expect(observedSummary).toBe('fresh digest');
        const reopened = childStores.getChild(PROJECT_A)!;
        expect(reopened.getState().session.map((item) => item.id)).toEqual(['ses_lead']);
        expect(reopened.getState().session[0]?.metadata).toEqual({ summary: 'fresh digest' });
    });

    const mount = async (node: React.ReactNode) => {
        const runtime = createRuntime();
        await act(async () => root.render(<SyncRuntimeContext.Provider value={runtime}>{node}</SyncRuntimeContext.Provider>));
    };

    const seedEvicted = (sessions: Session[]) => {
        const store = childStores.ensureChild(PROJECT_A, { bootstrap: false });
        store.setState({ session: sessions, sessionTotal: sessions.length, sessionListSource: 'authoritative' });
        flushPendingSessionWrites();
        childStores.disposeDirectory(PROJECT_A);
        expect(childStores.getChild(PROJECT_A)).toBeUndefined();
    };

    test('lead readers show the index record the directory store lacks and follow its metadata', async () => {
        useGlobalSessionsStore.getState().applySnapshot(
            [makeSession('ses_uncached', PROJECT_A, 'initial'), makeSession('ses_other', PROJECT_B, 'other')], [], 'ready',
        );
        childStores.ensureChild(PROJECT_A, { bootstrap: false });
        let shown: JsonValue | undefined;
        let otherProject: string | undefined;
        const Probe = () => {
            shown = useLeadSessionSelector('ses_uncached', PROJECT_A, (session) => session?.metadata?.summary);
            otherProject = useLeadSessionSelector('ses_other', PROJECT_A, (session) => session?.id);
            return null;
        };
        await mount(<Probe />);
        expect(shown).toBe('initial');
        expect(otherProject).toBeUndefined();

        await act(async () => useGlobalSessionsStore.getState().upsertSession(makeSession('ses_uncached', PROJECT_A, 'live patched')));
        expect(shown).toBe('live patched');
    });

    test('a session known to have moved leaves the former project, and a windowed child no list names stays', () => {
        const child = { ...makeSession('ses_child', PROJECT_A, 'child'), parentID: 'ses_lead' };
        const detached = { ...makeSession('ses_detached', '/outside', 'old'), parentID: 'ses_lead' };
        seedEvicted([child, detached, makeSession('ses_lead', PROJECT_A, 'old'), makeSession('ses_moved', PROJECT_A, 'old')]);
        useGlobalSessionsStore.getState().applySnapshot([
            { ...detached, metadata: { summary: 'new' } },
            makeSession('ses_lead', PROJECT_A, 'new'),
            makeSession('ses_moved', PROJECT_B, 'new'),
        ], [], 'ready');

        const { session } = childStores.ensureChild(PROJECT_A, { bootstrap: false }).getState();
        expect(session.map((item) => [item.id, item.metadata?.summary])).toEqual([
            ['ses_child', 'child'], ['ses_detached', 'new'], ['ses_lead', 'new'],
        ]);
    });

    test('an unrelated live write leaves the persisted lead open to a newer index record', async () => {
        seedEvicted([makeSession('ses_lead', PROJECT_A, 'old'), makeSession('ses_peer', PROJECT_A, 'peer')]);
        const store = childStores.ensureChild(PROJECT_A, { bootstrap: false });
        let shown: JsonValue | undefined;
        const Probe = () => {
            shown = useLeadSessionSelector('ses_lead', PROJECT_A, (session) => session?.metadata?.summary);
            return null;
        };
        await mount(<Probe />);
        const patch = (sessionID: string, summary: string) => handleEvent(
            PROJECT_A, { type: 'session.patched', properties: { sessionID, patch: { metadata: { summary } } } },
            childStores, createEventRoutingIndex(), getRuntimeKey(),
        );
        await act(async () => patch('ses_peer', 'peer changed'));
        expect(store.getState().sessionListSource).toBe('live');
        expect(shown).toBe('old');

        await act(async () => useGlobalSessionsStore.getState().applySnapshot([makeSession('ses_lead', PROJECT_A, 'new')], [], 'ready'));
        expect(shown).toBe('new');

        await act(async () => patch('ses_lead', 'live'));
        await act(async () => useGlobalSessionsStore.getState().applySnapshot([makeSession('ses_lead', PROJECT_A, 'index')], [], 'ready'));
        expect(shown).toBe('live');
    });

    const leadMetadata = (questions: number) => ({
        openchamber: { lead: { at: 1, digest: {
            questions: Array.from({ length: questions }, (_, index) => ({ id: `q${index}`, title: `Question ${index}`, at: 1 })),
            news: [], suggestions: [], updatedAt: questions,
        } } },
    });

    test('a rebuilt digest leaves the strip alone but an answer at the same timestamp updates its badge', async () => {
        const store = childStores.ensureChild(PROJECT_A, { bootstrap: false });
        const session = makeSession('ses_lead', PROJECT_A, '');
        const publish = (answered: string[]) => {
            const lead = { ...leadMetadata(2).openchamber.lead, answered };
            store.setState({ session: [{ ...session, metadata: { openchamber: { lead } } }] });
        };
        publish([]);
        let commits = 0;
        await mount(<I18nProvider><React.Profiler id="strip" onRender={() => { commits++; }}>
            <LeadDigestRow sessionId="ses_lead" directory={PROJECT_A} />
        </React.Profiler></I18nProvider>);
        const badge = () => document.querySelector('[data-lead-digest] [aria-hidden="true"]')?.textContent;
        expect(badge()).toBe('2');
        const initial = commits;
        await act(async () => publish([]));
        expect(commits).toBe(initial);
        await act(async () => publish(['q0@1']));
        expect(badge()).toBe('1');
    });

    const metadataEvents = [
        ['tagged WebSocket', {
            type: 'openchamber:session-metadata', properties: { sessionID: 'ses_lead', metadata: leadMetadata(2) },
        }],
        ['native SSE', {
            id: 'evt_1', created: 20, location: { directory: PROJECT_A }, type: 'session.metadata.updated',
            durable: { aggregateID: 'ses_lead', seq: 1, version: 1 }, data: { sessionID: 'ses_lead', metadata: leadMetadata(2) },
        }],
    ] as const;

    for (const [name, payload] of metadataEvents) test(`returning to the project shows a digest whose ${name} event no store could apply`, async () => {
        const lead = (questions: number): Session => ({ ...makeSession('ses_lead', PROJECT_A, ''), metadata: leadMetadata(questions) });
        seedEvicted([lead(1)]);
        const classified = classifyStreamPayload(payload, PROJECT_A);
        const events = classified.kind === 'events' ? classified.events : [];
        expect(events.map(({ directory, event }) => [directory, event.type])).toEqual([[PROJECT_A, 'session.patched']]);
        for (const { directory, event } of events) handleEvent(directory, event, childStores, createEventRoutingIndex(), getRuntimeKey());
        expect(childStores.getChild(PROJECT_A)).toBeUndefined();
        expect(useGlobalSessionsStore.getState().entityById.size).toBe(0);

        const unscoped = spyOn(opencodeClient, 'getSessionUnscoped').mockRejectedValue(new Error('not found'));
        let answer: (session: Session) => void = () => undefined;
        const getSession = spyOn(opencodeClient, 'getSession').mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
        const refresh: Refresh = (sessionID, directory = PROJECT_A) => (
            refreshSessionRecord({ childStores, sessionID, directory, runtimeKey: getRuntimeKey() })
        );
        const Column = () => {
            useSessionRecordRefresh({ sessionID: 'ses_lead', directory: PROJECT_A, ownsRecordRefresh: true, hasRenderableSnapshot: true }, refresh);
            return <LeadDigestRow sessionId="ses_lead" directory={PROJECT_A} />;
        };
        try {
            await mount(<I18nProvider><Column /></I18nProvider>);
            const waiting = () => document.querySelector('[data-lead-digest] [aria-hidden="true"]')?.textContent;
            expect(waiting()).toBe('1');
            expect(getSession).toHaveBeenCalledTimes(1);
            await act(async () => answer(lead(2)));
            expect(waiting()).toBe('2');
        } finally {
            getSession.mockRestore();
            unscoped.mockRestore();
        }
    });
});
