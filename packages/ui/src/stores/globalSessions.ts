import type { Session } from "@/lib/opencode/model";
import type { SessionListOptions, SessionPage } from "@/lib/opencode/client";
import { useSpacesStore, type SpaceMark } from "@/lib/spaces/spaces-store";
import { applyMachineHeadMark, applyNodeMarks, parseNodeMarks, type NodeMark } from "@/lib/locations/nodes-store";
import { runSessionListNetworkTask } from '@/lib/background-network';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { retry } from "@/sync/retry";
import { stripSessionListDetails } from "@/sync/sanitize";
import { internSessionRecord } from "@/sync/session-record-intern";
import { startSessionLoadPerformanceEvent } from "@/sync/session-load-performance";
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { keepHeldChildren } from './childSessionsWindow';
import { mergeSessionDirectoryMetadata } from './globalSessionStructure';
import type { GlobalSessionMutation } from './useGlobalSessionsStore';

export type GlobalSessionRecord = Session & {
    project?: {
        id: string;
        name?: string;
        worktree?: string;
    } | null;
};

export const filterManagedChatsForRuntime = (sessions: Session[], vscode: boolean): Session[] => (
    vscode
        ? sessions.filter((session) => !isChatDirectoryPath(session.directory))
        : sessions
);

const isArchivedSession = (session: GlobalSessionRecord): boolean => Boolean(session.time?.archived);

export const addUnlistedLiveSessions = (active: Session[], archived: readonly Session[], live?: readonly Session[]): Session[] => {
  if (!live || live.length === 0) return active;
  const listed = new Set([...active, ...archived].map((session) => session.id));
  const unlisted = live.filter((session) => {
    if (listed.has(session.id)) return false;
    listed.add(session.id);
    return true;
  });
  return unlisted.length > 0 ? [...active, ...unlisted] : active;
};

export const splitGlobalSessionsByArchived = <T extends GlobalSessionRecord>(
    sessions: T[],
): { active: T[]; archived: T[] } => {
    const active: T[] = [];
    const archived: T[] = [];
    for (const session of sessions) {
        if (isArchivedSession(session)) archived.push(session);
        else active.push(session);
    }
    return { active, archived };
};

export type SessionPageLister = (options: SessionListOptions) => Promise<SessionPage>;

export function readClippedMachineHeads(marks: NodeMark[] | null, refresh: (options: { machineId: string }) => Promise<boolean>) {
    for (const mark of marks ?? []) if (mark.clipped) void refresh({ machineId: mark.id });
}

export function applySpaceHeadMarks(marks: SpaceMark[]) {
    const state = useSpacesStore.getState();
    if (state.spaces.size !== marks.length || marks.some((mark) => {
        const previous = state.spaces.get(mark.id);
        return !previous || previous.name !== mark.name || previous.state !== mark.state
            || previous.projectDirectory !== mark.projectDirectory || previous.directory !== mark.directory;
    })) state.applyMarks(marks);
}

export function reconcileGlobalList(
    sessions: Session[],
    previous: { activeSessions: Session[]; archivedSessions: Session[] },
    marks: NodeMark[] | null,
    windowed: boolean,
) {
    const loaded = splitGlobalSessionsByArchived(sessions);
    const held = keepHeldChildren(loaded, previous, sessions, windowed);
    const partial = marks && new Set(marks.filter((mark) => mark.state !== 'complete').map((mark) => mark.id));
    if (partial?.size === 0) return held;
    const listed = new Set(sessions.map((session) => session.id));
    const retain = (record: Session) => {
        const node = nodeIdOfLocation(record.directory);
        return node && (!partial || partial.has(node)) && !listed.has(record.id);
    };
    return {
        active: held.active.concat(previous.activeSessions.filter(retain)),
        archived: held.archived.concat(previous.archivedSessions.filter(retain)),
    };
}

export async function readGlobalHead(list: SessionPageLister, pageSize: number, rootsOnly: boolean, isKnown: (session: Session) => boolean, machineId?: string) {
    let spaceMarks: SpaceMark[] = [];
    const completeNodes = new Set<string>();
    const sessions = await listGlobalSessionPages(list, {
        pageSize: machineId ? 100 : pageSize, rootsOnly, machineId,
        onSpaces: (spaces) => { spaceMarks = spaces ?? []; },
        onNodes: (nodes) => { for (const node of nodes ?? []) if (node.state === 'complete') completeNodes.add(node.id); },
        stopAfterPage: (page) => page.some(isKnown),
    });
    return { sessions, spaceMarks, completeNodes };
}

export function sessionHeadMutations(
    sessions: Session[], completeNodes: Set<string>, baselineRevision: number,
    state: { entityById: ReadonlyMap<string, Session>; mutationRevisionBySessionId: ReadonlyMap<string, number> },
    sameRecord: (existing: Session, incoming: Session) => boolean,
): GlobalSessionMutation[] {
    const mutations: GlobalSessionMutation[] = [];
    const unchangedSinceRead = (id: string) => (state.mutationRevisionBySessionId.get(id) ?? 0) <= baselineRevision;
    if (completeNodes.size) {
        const listed = new Set(sessions.map((session) => session.id));
        for (const session of state.entityById.values()) {
            if (completeNodes.has(nodeIdOfLocation(session.directory) ?? '') && !listed.has(session.id) && unchangedSinceRead(session.id)) {
                mutations.push({ type: 'remove', sessionId: session.id });
            }
        }
    }
    for (const session of sessions) {
        if (!unchangedSinceRead(session.id)) continue;
        const existing = state.entityById.get(session.id);
        if (existing && nodeIdOfLocation(session.directory) && (existing.time?.updated ?? 0) > (session.time?.updated ?? 0)) continue;
        const merged = mergeSessionDirectoryMetadata(session, existing);
        if (!existing || !sameRecord(existing, merged)) mutations.push({ type: 'upsert', session: merged });
    }
    return mutations;
}

export async function listGlobalSessionPages(
    listPage: SessionPageLister,
    options: {
        directory?: string;
        machineId?: string;
        parentID?: string;
        rootsOnly?: boolean;
        pageSize: number;
        onPage?: (sessions: GlobalSessionRecord[]) => void;
        stopAfterPage?: (sessions: GlobalSessionRecord[]) => boolean;
        onSpaces?: (spaces: SpaceMark[] | null) => void;
        onNodes?: (nodes: NodeMark[] | null) => void;
    },
): Promise<GlobalSessionRecord[]> {
    const all: GlobalSessionRecord[] = [];
    const isCurrent = captureRuntimeInstance();
    const runtimeKey = getRuntimeKey();
    const seenIds = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    const operation = options.directory ? "bootstrap.sessions.all" : "global-sessions.all";

    while (true) {
        let attempts = 0;
        const finishPerformanceEvent = startSessionLoadPerformanceEvent({
            operation,
            caller: cursor === undefined ? "initial-page" : "pagination",
        });
        const page = await retry(
            () => runSessionListNetworkTask(async () => {
                if (!isCurrent()) throw new Error('Runtime instance changed');
                attempts += 1;
                return await listPage({
                    ...(options.directory ? { directory: options.directory } : { global: true }),
                    ...(options.machineId && { machineId: options.machineId }),
                    parentID: options.parentID,
                    rootsOnly: options.rootsOnly,
                    limit: options.pageSize,
                    ...(cursor !== undefined ? { cursor } : {}),
                });
            }),
            { attempts: 3, delay: 500, retryIf: () => isCurrent() },
        ).catch((error) => {
            finishPerformanceEvent("error", { retryCount: Math.max(0, attempts - 1) });
            throw error;
        });

        if (page === undefined || !isCurrent()) {
            finishPerformanceEvent("error", { retryCount: Math.max(0, attempts - 1) });
            throw new Error('Runtime instance changed');
        }
        if (cursor === undefined) {
            if (!options.machineId) options.onSpaces?.(page.spaces ?? null);
            if (!options.directory) {
                const nodes = parseNodeMarks(page.nodes);
                if (options.machineId) {
                    const target = nodes?.find((node) => node.id === options.machineId);
                    if (target) applyMachineHeadMark(target);
                    options.onNodes?.(target ? [target] : null);
                } else {
                    applyNodeMarks(nodes);
                    options.onNodes?.(nodes);
                }
            }
        }
        const payload = page.sessions.map((session) => stripSessionListDetails(session) as GlobalSessionRecord);
        finishPerformanceEvent("complete", {
            retryCount: Math.max(0, attempts - 1),
            recordCount: payload.length,
        });

        const accepted: GlobalSessionRecord[] = [];
        for (const parsed of payload) {
            if (!parsed?.id || seenIds.has(parsed.id)) continue;
            if (options.machineId && nodeIdOfLocation(parsed.directory) !== options.machineId) continue;
            seenIds.add(parsed.id);
            const session = internSessionRecord(runtimeKey, parsed);
            all.push(session);
            accepted.push(session);
        }
        if (accepted.length > 0) {
            options.onPage?.(accepted);
        }

        const next = page.cursor.next;
        if (!next || options.machineId) break;
        if (seenCursors.has(next) || (accepted.length === 0 && !options.rootsOnly)) {
            throw new Error("Session pagination did not advance; retaining the previous snapshot");
        }
        seenCursors.add(next);
        if (options.stopAfterPage?.(accepted)) break;
        cursor = next;
    }

    return all;
}
