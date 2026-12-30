import type { StoreApi } from 'zustand';
import { captureChatDirectoryCleanup, createChatDirectory, deleteChatDirectory } from '@/lib/chatDirectories';
import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { trackPreparedChatFolder } from '@/lib/unconfirmedSends';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { watchDraftCreation, type DraftCreation } from './draft-creation';
import type { SessionUIState } from './session-ui-store';
import { getAllSyncSessions } from './sync-refs';

type Store = StoreApi<SessionUIState>;
type Cleanup = Awaited<ReturnType<typeof captureChatDirectoryCleanup>>;
const removals = new Map<string, symbol>();

export function retainPreparedChatFolder(directory: string) {
    removals.delete(normalizePath(directory) ?? directory);
}

function inUse(store: Store, root: string) {
    const inside = (path?: string | null) => {
        const folder = normalizePath(path);
        return folder === root || folder?.startsWith(`${root}/`);
    };
    const state = store.getState();
    if (inside(state.newSessionDraft.preparedChatDirectory)) return true;
    if (state.currentSessionId && inside(state.currentSessionDirectory)) return true;
    if (getAllSyncSessions().some(session => inside(session.directory))) return true;
    for (const session of useGlobalSessionsStore.getState().entityById.values()) {
        if (inside(session.directory)) return true;
    }
    return false;
}

function guardRemoval(store: Store, directory: string) {
    const root = normalizePath(directory) ?? directory;
    const token = Symbol();
    removals.set(root, token);
    return {
        current: () => removals.get(root) === token && !inUse(store, root),
        done: () => { if (removals.get(root) === token) removals.delete(root); },
    };
}

export function discardPreparedChatFolder(store: Store, directory: string) {
    const guard = guardRemoval(store, directory);
    void deleteChatDirectory(directory, guard).catch(() => undefined).finally(guard.done);
}

export async function cleanupConsumedChatFolder(
    store: Store, owner: DraftCreation | null, directory: string | null | undefined, cleanup: Cleanup | null,
) {
    if (!directory || !cleanup || !owner?.ownsPrivateFolder(directory) || inUse(store, directory)) return;
    await cleanup(directory, guardRemoval(store, directory));
}

let pending: { current: () => boolean; promise: Promise<string | null> } | undefined;

export async function prepareChatDraftDirectory(store: Store): Promise<string | null> {
    const draft = store.getState().newSessionDraft;
    if (!draft.open || draft.target !== 'chat') return null;
    if (draft.preparedChatDirectory) return draft.preparedChatDirectory;
    if (pending?.current()) return pending.promise;

    const owner = watchDraftCreation(store, draft, null, 'prepare');
    if (!owner) return null;
    const runtimeKey = getRuntimeKey();
    const prepare = async () => {
        const cleanup = await captureChatDirectoryCleanup(runtimeKey);
        if (!owner.current()) return null;
        const directory = await createChatDirectory(undefined, owner.current);
        const live = store.getState().newSessionDraft;
        if (!owner.current() || live.preparedChatDirectory) {
            await cleanup(directory, guardRemoval(store, directory));
            return null;
        }
        if (pending?.current === owner.current) pending = undefined;
        trackPreparedChatFolder(runtimeKey, directory);
        store.setState({ newSessionDraft: { ...live, preparedChatDirectory: directory } });
        return owner.current() && store.getState().newSessionDraft.preparedChatDirectory === directory ? directory : null;
    };
    const promise = prepare();
    pending = { current: owner.current, promise };
    try {
        return await promise;
    } catch (error) {
        if (!owner.current()) return null;
        throw error;
    } finally {
        owner.stop();
        if (pending?.promise === promise) pending = undefined;
    }
}
