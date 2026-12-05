import type { Session } from "@/lib/opencode/model";
import type { SessionListOptions, SessionPage } from "@/lib/opencode/client";
import type { SpaceMark } from "@/lib/spaces/spaces-store";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { runSessionListNetworkTask } from '@/lib/background-network';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { retry } from "@/sync/retry";
import { stripSessionListDetails } from "@/sync/sanitize";
import { internSessionRecord } from "@/sync/session-record-intern";
import { startSessionLoadPerformanceEvent } from "@/sync/session-load-performance";
import { isChatDirectoryPath } from '@/lib/chatDirectories';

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

export async function listGlobalSessionPages(
    listPage: SessionPageLister,
    options: {
        directory?: string;
        parentID?: string;
        rootsOnly?: boolean;
        pageSize: number;
        onPage?: (sessions: GlobalSessionRecord[]) => void;
        stopAfterPage?: (sessions: GlobalSessionRecord[]) => boolean;
        onSpaces?: (spaces: SpaceMark[] | null) => void;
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
            options.onSpaces?.(page.spaces ?? null);
            if (!options.directory) applyNodeMarks(parseNodeMarks(page.nodes));
        }
        const payload = page.sessions.map((session) => stripSessionListDetails(session) as GlobalSessionRecord);
        finishPerformanceEvent("complete", {
            retryCount: Math.max(0, attempts - 1),
            recordCount: payload.length,
        });

        const accepted: GlobalSessionRecord[] = [];
        for (const parsed of payload) {
            if (!parsed?.id || seenIds.has(parsed.id)) continue;
            seenIds.add(parsed.id);
            const session = internSessionRecord(runtimeKey, parsed);
            all.push(session);
            accepted.push(session);
        }
        if (accepted.length > 0) {
            options.onPage?.(accepted);
        }

        const next = page.cursor.next;
        if (!next) break;
        if (seenCursors.has(next) || (accepted.length === 0 && !options.rootsOnly)) {
            throw new Error("Session pagination did not advance; retaining the previous snapshot");
        }
        seenCursors.add(next);
        if (options.stopAfterPage?.(accepted)) break;
        cursor = next;
    }

    return all;
}
