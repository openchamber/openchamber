export { createUpstreamReadSignal, type UpstreamReadOptions } from './upstream-read-signal.js';
export { createSseBoundaryTracker } from '../event-stream/sse-output.js';
import http from 'node:http';
import { type SessionDirectoryCanonicalizer } from './directory-canonicalization.js';
import { getWorktreeBootstrapStatus, waitForWorktreeRemoval } from '../git/service.js';
import { type ChatReplies } from './message-routes.js';
import type { Application, Response } from '../shared/http-contracts.js';
import type { OpenCodeLifecycleState } from './lifecycle.js';
import type { OpenCodeTrust } from '../opencode-trust/index.js';
import type { createHiddenSessionRegistry } from './hidden-sessions.js';
import type { createMcpOAuthSignIn } from './mcp-oauth.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { type StoredSessionState } from './stored-session-state.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
export interface OpenCodeProxyDependencies {
    fs?: {
        promises: {
            realpath: (directory: string) => Promise<string>;
        };
    };
    chatsRoot?: string | null;
    getSessionDirectoryCanonicalizer?: SessionDirectoryCanonicalizer | null;
    OPEN_CODE_READY_GRACE_MS: number;
    LONG_REQUEST_TIMEOUT_MS: number;
    getRuntime: () => Pick<OpenCodeLifecycleState, 'openCodePort' | 'openCodeBaseUrl' | 'isOpenCodeReady' | 'openCodeNotReadySince' | 'isRestartingOpenCode'>;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    buildOpenCodeUrl: (route: string, prefix: string) => string;
    SSE_HEARTBEAT_INTERVAL_MS?: number;
    SSE_UPSTREAM_STALL_TIMEOUT_MS?: number;
    SESSION_UPSTREAM_TIMEOUT_MS?: number;
    getSseUpstreamStallTimeoutMs?: () => number;
    readWorktreeBootstrapStatus?: typeof getWorktreeBootstrapStatus;
    WORKTREE_READY_TIMEOUT_MS?: number;
    waitForWorktreeRemovalToSettle?: typeof waitForWorktreeRemoval;
    WORKTREE_REMOVAL_HOLD_MS?: number;
    getArchivedSessions?: (() => Promise<Record<string, number | null>>) | null;
    getStoredSessionState?: (() => Promise<StoredSessionState | null>) | null;
    chatReplies?: ChatReplies;
    getUnreadBaseline?: (() => Promise<number | null>) | null;
    mergeSpaceSessionList?: (<Payload>(payload: Payload, limit?: number, machineId?: string) => Promise<Payload | unknown[] | MergedSessionList>) | null;
    machineAwareHostLimit?: (limit: number) => number;
    spaceEventHub?: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent'> | null;
    hiddenSessions?: ReturnType<typeof createHiddenSessionRegistry> | null;
    openCodeTrust?: OpenCodeTrust | null;
    mcpOAuthSignIn?: ReturnType<typeof createMcpOAuthSignIn> | null;
    registerAccountActivation?: ((app: Application) => void) | null;
}
export interface SessionRevertMarker {
    messageID?: string;
    partID?: string;
}
export interface SanitizedSessionListItem {
    id?: unknown;
    parentID?: unknown;
    projectID?: unknown;
    location?: unknown;
    subpath?: unknown;
    title?: unknown;
    agent?: unknown;
    model?: unknown;
    cost?: unknown;
    tokens?: unknown;
    outcome?: unknown;
    time?: unknown;
    metadata?: unknown;
    fork?: unknown;
    revert?: SessionRevertMarker;
}
export declare const createOpenCodeProxyAgent: (target: string | null | undefined) => http.Agent;
export declare const applyOwnedArchiveState: <Session>(session: Session, archivedById: Record<string, number | null> | null) => Session;
export declare const normalizeForwardedDirectoryHeaders: <Headers extends http.IncomingHttpHeaders>(headers: Headers) => Headers;
export declare const writeSseChunkWithBackpressure: (res: Response, value: string | Uint8Array | undefined, signal?: AbortSignal) => Promise<boolean>;
export declare const sanitizeSessionListItem: <Session>(session: Session) => Session | SanitizedSessionListItem;
export declare const sanitizeSessionListPayload: <Payload>(payload: Payload) => Payload | any[];
export declare const registerOpenCodeProxy: (app: Application, deps: OpenCodeProxyDependencies) => void;
