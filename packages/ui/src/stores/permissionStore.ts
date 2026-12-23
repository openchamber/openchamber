import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import type { Session } from "@/lib/opencode/model";
import {
    permissionPolicyWireSchema,
    policySnapshotFromWire,
    resolvePermissionMode,
    linkedParentOf,
    sessionPermissionModeOf,
    withSessionPermissionMode,
    type PermissionMode,
    type PermissionModeMap,
    type PermissionPolicySnapshot,
} from "./utils/permissionAutoAccept";
import { getKnownSession } from "@/sync/known-session";
import { runtimeFetch, type RuntimeFetchOptions } from "@/lib/runtime-fetch";
import { isVSCodeRuntime } from "@/lib/desktop";
import { createDeferredSafeJSONStorage } from "./utils/safeStorage";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";

interface PermissionStore {
    modes: PermissionModeMap;
    pending: PermissionModeMap;
    loaded: boolean;
    saving: boolean;
    lastAppliedRevision: number;
    legacyCandidate: Record<string, boolean> | null;
    legacyRuntimeKey: string | null;
    hydrate: () => Promise<void>;
    applySnapshot: (snapshot: PermissionPolicySnapshot, expectedRuntimeKey?: string) => void;
    reset: () => void;
    getSessionMode: (sessionId: string) => PermissionMode;
    setSessionMode: (sessionId: string, mode: PermissionMode) => Promise<void>;
}

const readSnapshot = async (response: Response): Promise<PermissionPolicySnapshot> => {
    if (!response.ok) throw new Error(`Permission auto-accept request failed (${response.status})`);
    const parsed = permissionPolicyWireSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error("Invalid permission auto-accept response");
    return policySnapshotFromWire(parsed.data);
};

const requestSnapshot = async (path: string, init?: RuntimeFetchOptions) => readSnapshot(await runtimeFetch(path, init));

const putSessionMode = (sessionId: string, mode: PermissionMode, directory?: string) => requestSnapshot(
    `/api/permission-auto-accept/sessions/${encodeURIComponent(sessionId)}`,
    {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, enabled: mode !== "ask", directory }),
        directory: directory ?? null,
    },
);

const knownSession = (sessionId: string): Session | undefined => getKnownSession(sessionId);

const sessionDirectoryOf = (sessionId: string): string | null => (
    knownSession(sessionId)?.directory ?? useSessionUIStore.getState().getDirectoryForSession(sessionId)
);

const LINEAGE_LIMIT = 32;

const metadataModeOf = (pending: PermissionModeMap, sessionId: string): PermissionMode => {
    let current: string | undefined = sessionId;
    for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
        const session = knownSession(current);
        const mode = pending[current] ?? sessionPermissionModeOf(session?.metadata);
        if (mode) return mode;
        current = session?.parentID ?? linkedParentOf(session?.metadata) ?? undefined;
    }
    return "ask";
};

type PermissionOperation = { generation: number; runtimeKey: string; sequence: number };
let generation = 0;
let operationSequence = 0;
let latestStartedSequence = 0;
const pendingSavingOperations = new Set<number>();

const beginOperation = (): PermissionOperation => {
    const operation = { generation, runtimeKey: getRuntimeKey(), sequence: ++operationSequence };
    latestStartedSequence = operation.sequence;
    return operation;
};

const isCurrentOperation = (operation: PermissionOperation) => (
    operation.generation === generation && operation.runtimeKey === getRuntimeKey()
);

const legacySessionsSchema = z.record(z.string().min(1), z.boolean());

const persistedV1Schema = z.object({
    autoAccept: legacySessionsSchema.catch({}).default({}),
}).catch({ autoAccept: {} });

const persistedV2Schema = z.object({
    legacyCandidate: legacySessionsSchema.nullable().catch(null).default(null),
    legacyRuntimeKey: z.string().nullable().catch(null).default(null),
}).catch({ legacyCandidate: null, legacyRuntimeKey: null });

const withoutPending = (pending: PermissionModeMap, sessionId: string): PermissionModeMap => {
    const next = { ...pending };
    delete next[sessionId];
    return next;
};

export const usePermissionStore = create<PermissionStore>()(persist((set, get) => ({
    modes: {},
    pending: {},
    loaded: false,
    saving: false,
    lastAppliedRevision: -1,
    legacyCandidate: null,
    legacyRuntimeKey: null,

    hydrate: async () => {
        if (!isVSCodeRuntime()) return;
        const operation = beginOperation();
        const legacyCandidate = get().legacyCandidate;
        let legacyRuntimeKey = get().legacyRuntimeKey;
        if (legacyCandidate && !legacyRuntimeKey) {
            legacyRuntimeKey = operation.runtimeKey;
            set({ legacyRuntimeKey });
        }
        let snapshot = await requestSnapshot("/api/permission-auto-accept");
        if (!isCurrentOperation(operation)) return;
        const legacyEntries = legacyRuntimeKey === operation.runtimeKey
            ? Object.entries(legacyCandidate ?? {})
            : [];
        if (Object.keys(snapshot.modes).length === 0 && legacyEntries.length > 0) {
            for (const [sessionId, enabled] of legacyEntries) {
                if (!sessionId) continue;
                snapshot = await putSessionMode(sessionId, enabled ? "auto" : "ask");
                if (!isCurrentOperation(operation)) return;
            }
        }
        if (!isCurrentOperation(operation)) return;
        if (snapshot.revision === undefined && operation.sequence !== latestStartedSequence) return;
        get().applySnapshot(snapshot, operation.runtimeKey);
        if (legacyRuntimeKey === operation.runtimeKey) {
            set({ legacyCandidate: null, legacyRuntimeKey: null });
        }
    },

    reset: () => {
        generation += 1;
        latestStartedSequence = 0;
        pendingSavingOperations.clear();
        set({ modes: {}, pending: {}, loaded: false, saving: false, lastAppliedRevision: -1 });
    },

    applySnapshot: (snapshot, expectedRuntimeKey) => {
        if (expectedRuntimeKey && expectedRuntimeKey !== getRuntimeKey()) return;
        const { revision } = snapshot;
        set((state) => {
            if (revision === undefined) {
                return state.lastAppliedRevision >= 0 ? state : { modes: snapshot.modes, loaded: true };
            }
            if (revision < state.lastAppliedRevision) return state;
            return { modes: snapshot.modes, loaded: true, lastAppliedRevision: revision };
        });
    },

    getSessionMode: (sessionId) => {
        if (!sessionId) return "ask";
        if (!isVSCodeRuntime()) return metadataModeOf(get().pending, sessionId);
        const modes = get().modes;
        if (Object.keys(modes).length === 0) return "ask";
        const sessionById = new Map<string, Session>();
        let current: string | undefined = sessionId;
        for (let depth = 0; current && depth < LINEAGE_LIMIT; depth += 1) {
            const session = getKnownSession(current);
            if (!session) break;
            sessionById.set(current, session);
            current = session.parentID ?? undefined;
        }
        return resolvePermissionMode({ modes, sessions: [], sessionById, sessionID: sessionId });
    },

    setSessionMode: async (sessionId, mode) => {
        if (!sessionId) return;
        const operation = beginOperation();
        pendingSavingOperations.add(operation.sequence);
        set({ saving: true });
        const directory = sessionDirectoryOf(sessionId)
            ?? opencodeClient.getDirectory()
            ?? undefined;
        try {
            if (!isVSCodeRuntime()) {
                set((state) => ({ pending: { ...state.pending, [sessionId]: mode } }));
                const { patchSessionMetadata } = await import("@/sync/session-actions");
                await patchSessionMetadata(sessionId, directory, (metadata) => withSessionPermissionMode(metadata, mode), operation.runtimeKey);
                return;
            }
            const snapshot = await putSessionMode(sessionId, mode, directory);
            if (!isCurrentOperation(operation)) return;
            if (snapshot.revision === undefined && operation.sequence !== latestStartedSequence) return;
            get().applySnapshot(snapshot, operation.runtimeKey);
            if (isCurrentOperation(operation) && mode !== "ask") {
                const { reconcileVSCodePendingPermissions } = await import("@/sync/vscode-permission-auto-accept");
                if (isCurrentOperation(operation)) {
                    void reconcileVSCodePendingPermissions(directory).catch(() => undefined);
                }
            }
        } finally {
            if (isCurrentOperation(operation)) {
                pendingSavingOperations.delete(operation.sequence);
                set((state) => ({
                    saving: pendingSavingOperations.size > 0,
                    pending: state.pending[sessionId] === mode ? withoutPending(state.pending, sessionId) : state.pending,
                }));
            }
        }
    },

}), {
    name: "permission-store",
    storage: createDeferredSafeJSONStorage(),
    version: 2,
    migrate: (persisted, version) => {
        if (version < 2) {
            const legacyCandidate = persistedV1Schema.parse(persisted ?? {}).autoAccept;
            return {
                legacyCandidate: Object.keys(legacyCandidate).length > 0 ? legacyCandidate : null,
                legacyRuntimeKey: null,
            };
        }
        return persistedV2Schema.parse(persisted ?? {});
    },
    partialize: (state) => ({
        legacyCandidate: state.legacyCandidate,
        legacyRuntimeKey: state.legacyRuntimeKey,
    }),
}));
