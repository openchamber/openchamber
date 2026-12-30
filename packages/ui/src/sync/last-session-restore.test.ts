import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { clearLastActiveSession, persistLastActiveSession, readLastActiveSession } from './last-session-cache';
import { beginLastSessionRestore, restoreLastActiveSession } from './last-session-restore';
import type { SetCurrentSessionOptions } from './session-selection-options';
import { useSessionUIStore } from './session-ui-store';
import { endAppStart, isStartChat } from './start-chat';

const session = (id: string): Session => ({
    id,
    projectID: 'project',
    directory: '/repo',
    title: id,
    time: { created: 1, updated: 1 },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

const originalSetCurrentSession = useSessionUIStore.getState().setCurrentSession;
const originalProjects = useProjectsStore.getState().projects;
let selected: Array<{ id: string | null; directory: string | null | undefined }> = [];
let selectedOptions: Array<SetCurrentSessionOptions | undefined> = [];

beforeEach(() => {
    endAppStart();
    useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo' }, { id: 'other', path: '/other-project' }] });
    selected = [];
    selectedOptions = [];
    useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionKeepsSingleProject: false,
        setCurrentSession: (id, directory, options) => {
            selected.push({ id, directory });
            selectedOptions.push(options);
        },
    });
    useGlobalSessionsStore.setState({
        hasLoaded: true,
        status: 'ready',
        activeSessions: [session('ses_open'), session('ses_other')],
        archivedSessions: [],
    });
    clearLastActiveSession(getRuntimeKey());
});

afterEach(() => {
    useProjectsStore.setState({ projects: originalProjects });
    useSessionUIStore.setState({ setCurrentSession: originalSetCurrentSession, currentSessionId: null, currentSessionDirectory: null, currentSessionKeepsSingleProject: false });
    clearLastActiveSession(getRuntimeKey());
});

describe('restoreLastActiveSession', () => {
    test('reopens exactly the session left open', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });

        expect(await restoreLastActiveSession({ refresh: false })).toBe('restored');
        expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
        expect(selectedOptions).toEqual([{ keepSingleProject: true }]);
        expect(isStartChat(getRuntimeKey(), 'ses_open')).toBe(true);
    });

    test('does not reopen a session outside every project, which would admit its folder', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        useProjectsStore.setState({ projects: [] });

        expect(await restoreLastActiveSession({ refresh: false })).toBe('none');
        beginLastSessionRestore({ selectNow: true, refresh: false });
        expect(selected).toEqual([]);
    });

    test('leaves the launch alone without a pointer', async () => {
        expect(await restoreLastActiveSession({ refresh: false })).toBe('none');
        expect(selected).toEqual([]);
    });

    test('does not replace a session a link already opened', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        useSessionUIStore.setState({ currentSessionId: 'ses_other' });

        expect(await restoreLastActiveSession({ refresh: false })).toBe('none');
        expect(selected).toEqual([]);
    });

    test('drops the pointer to a session that no longer exists', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_deleted', directory: '/repo' });

        expect(await restoreLastActiveSession({ refresh: false })).toBe('none');
        expect(selected).toEqual([]);
        expect(readLastActiveSession(getRuntimeKey())).toBeNull();
    });

    test('keeps the pointer and reports failure when the session list could not be read', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        // Cold start: OpenCode is not ready, so the load falls back to what the
        // store holds and marks it as an error instead of rejecting.
        const originalLoadSessions = useGlobalSessionsStore.getState().loadSessions;
        useGlobalSessionsStore.setState({
            hasLoaded: false,
            status: 'idle',
            activeSessions: [],
            loadSessions: async () => {
                useGlobalSessionsStore.setState({ status: 'error' });
                return { activeSessions: [], archivedSessions: [] };
            },
        });
        try {
            expect(await restoreLastActiveSession({ refresh: false })).toBe('failed');
            expect(selected).toEqual([]);
            expect(readLastActiveSession(getRuntimeKey())?.sessionId).toBe('ses_open');

            // Once OpenCode is ready the retry finds the session.
            useGlobalSessionsStore.setState({
                loadSessions: async () => {
                    useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready', activeSessions: [session('ses_open')] });
                    return { activeSessions: [session('ses_open')], archivedSessions: [] };
                },
            });
            expect(await restoreLastActiveSession({ refresh: false })).toBe('restored');
            expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
        } finally {
            useGlobalSessionsStore.setState({ loadSessions: originalLoadSessions });
        }
    });

    test('a failed refresh after an earlier load is not authoritative either', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        const originalLoadSessions = useGlobalSessionsStore.getState().loadSessions;
        useGlobalSessionsStore.setState({
            loadSessions: async () => {
                useGlobalSessionsStore.setState({ status: 'error', activeSessions: [] });
                return { activeSessions: [], archivedSessions: [] };
            },
        });
        try {
            expect(await restoreLastActiveSession({ refresh: true })).toBe('failed');
            expect(readLastActiveSession(getRuntimeKey())?.sessionId).toBe('ses_open');
        } finally {
            useGlobalSessionsStore.setState({ loadSessions: originalLoadSessions });
        }
    });
});

describe('beginLastSessionRestore', () => {
    // Selection here moves the store, as the real action does, so "the user
    // opened something else" can be told apart from "still on the restored one".
    beforeEach(() => {
        useSessionUIStore.setState({
            setCurrentSession: (id, directory, options) => {
                selected.push({ id, directory });
                selectedOptions.push(options);
                useSessionUIStore.setState({
                    currentSessionId: id,
                    currentSessionDirectory: id ? directory ?? null : null,
                    currentSessionKeepsSingleProject: Boolean(id && options?.keepSingleProject),
                });
            },
        });
    });

    const holdSessionList = () => {
        const original = useGlobalSessionsStore.getState().loadSessions;
        let loads = 0;
        let answer: (sessions: Session[] | null) => void = () => undefined;
        useGlobalSessionsStore.setState({
            hasLoaded: false,
            status: 'idle',
            loadSessions: () => {
                loads += 1;
                return new Promise((resolve) => {
                    answer = (sessions) => {
                        if (sessions === null) {
                            useGlobalSessionsStore.setState({ status: 'error' });
                            resolve({ activeSessions: [], archivedSessions: [] });
                            return;
                        }
                        useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready', activeSessions: sessions });
                        resolve({ activeSessions: sessions, archivedSessions: [] });
                    };
                });
            },
        });
        return {
            loads: () => loads,
            answer: (sessions: Session[] | null) => answer(sessions),
            restore: () => useGlobalSessionsStore.setState({ loadSessions: original }),
        };
    };

    test('opens the last session at once, without waiting for the session list', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        const list = holdSessionList();
        try {
            const attempt = beginLastSessionRestore({ selectNow: true, refresh: false });
            // Selected synchronously, before the list was even asked for.
            expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
            expect(selectedOptions).toEqual([{ keepSingleProject: true }]);
            expect(isStartChat(getRuntimeKey(), 'ses_open')).toBe(true);
            expect(list.loads()).toBe(0);

            const result = attempt();
            list.answer([session('ses_open')]);
            expect(await result).toBe('restored');
            expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
            expect(readLastActiveSession(getRuntimeKey())?.sessionId).toBe('ses_open');
        } finally {
            list.restore();
        }
    });

    for (const explicitReopen of [false, true]) {
        test(`preserves the current picker policy when the confirmed directory changes, explicit reopen: ${explicitReopen}`, async () => {
            persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
            const list = holdSessionList();
            try {
                const attempt = beginLastSessionRestore({ selectNow: true, refresh: false });
                const result = attempt();
                expect(useSessionUIStore.getState().currentSessionKeepsSingleProject).toBe(true);

                if (explicitReopen) {
                    useSessionUIStore.getState().setCurrentSession('ses_open', '/repo');
                }
                list.answer([{ ...session('ses_open'), directory: '/other-project', projectID: 'other-project' }]);

                expect(await result).toBe('restored');
                expect(selected.at(-1)).toEqual({ id: 'ses_open', directory: '/other-project' });
                expect(selectedOptions.at(-1)).toEqual({ keepSingleProject: !explicitReopen });
                expect(useSessionUIStore.getState().currentSessionKeepsSingleProject).toBe(!explicitReopen);
            } finally {
                list.restore();
            }
        });
    }

    test('takes the directory from the persisted session list when the pointer has none', () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: null });
        const original = useGlobalSessionsStore.getState().entityById;
        useGlobalSessionsStore.setState({ entityById: new Map([['ses_open', session('ses_open')]]) });
        try {
            beginLastSessionRestore({ selectNow: true, refresh: false });
            expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
        } finally {
            useGlobalSessionsStore.setState({ entityById: original });
        }
    });

    test('waits for the session list when the directory is unknown', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: null });
        const original = useGlobalSessionsStore.getState().entityById;
        useGlobalSessionsStore.setState({ entityById: new Map() });
        const list = holdSessionList();
        try {
            const attempt = beginLastSessionRestore({ selectNow: true, refresh: false });
            expect(selected).toEqual([]);
            const result = attempt();
            list.answer([session('ses_open')]);
            expect(await result).toBe('restored');
            expect(selected).toEqual([{ id: 'ses_open', directory: '/repo' }]);
        } finally {
            list.restore();
            useGlobalSessionsStore.setState({ entityById: original });
        }
    });

    test('does not reopen at once when the cached record moved outside every project', () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_moved_out', directory: '/repo' });
        useGlobalSessionsStore.getState().upsertSession({ ...session('ses_moved_out'), directory: '/outside' });
        beginLastSessionRestore({ selectNow: true, refresh: false });
        expect(selected).toEqual([]);
    });

    test('leaves the launch to a route that names a session', () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_open', directory: '/repo' });
        beginLastSessionRestore({ selectNow: false, refresh: false });
        expect(selected).toEqual([]);
    });

    test('falls back to the draft and drops the pointer when the list says the session is gone', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_deleted', directory: '/repo' });
        const list = holdSessionList();
        try {
            const attempt = beginLastSessionRestore({ selectNow: true, refresh: false });
            expect(useSessionUIStore.getState().currentSessionId).toBe('ses_deleted');

            // OpenCode still starting: the list proves nothing, nothing changes.
            const early = attempt();
            list.answer(null);
            expect(await early).toBe('failed');
            expect(useSessionUIStore.getState().currentSessionId).toBe('ses_deleted');
            expect(readLastActiveSession(getRuntimeKey())?.sessionId).toBe('ses_deleted');

            const result = attempt();
            list.answer([session('ses_other')]);
            expect(await result).toBe('none');
            expect(useSessionUIStore.getState().currentSessionId).toBeNull();
            expect(readLastActiveSession(getRuntimeKey())).toBeNull();
        } finally {
            list.restore();
        }
    });

    test('keeps what the user opened meanwhile when the reopened session turns out gone', async () => {
        persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_deleted', directory: '/repo' });
        const list = holdSessionList();
        try {
            const attempt = beginLastSessionRestore({ selectNow: true, refresh: false });
            const result = attempt();
            // The user clicks another session while the list loads; selecting
            // it moves the pointer, as setCurrentSession does.
            useSessionUIStore.getState().setCurrentSession('ses_other', '/repo');
            persistLastActiveSession(getRuntimeKey(), { sessionId: 'ses_other', directory: '/repo' });
            list.answer([session('ses_other')]);
            expect(await result).toBe('none');
            expect(useSessionUIStore.getState().currentSessionId).toBe('ses_other');
            expect(readLastActiveSession(getRuntimeKey())?.sessionId).toBe('ses_other');
        } finally {
            list.restore();
        }
    });
});
