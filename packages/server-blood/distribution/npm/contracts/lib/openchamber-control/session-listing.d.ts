import type { SessionInfo } from '@opencode/client';
import type { ControlClient } from './opencode-client.js';
import type { ControlInput, PublicSessionStatus } from './contracts.js';
import type { ListedSession, ListedSessionRecord } from './listed-session.js';
import type { SessionReportDependencies } from './session-report.js';
import type { WatchedItem } from '../dispatch-results/bound-wait.js';
import type { createWorkMembership } from '../session-work/membership.js';
import type { createOpenChamberSessionService } from '../openchamber-sessions/routes.js';
type Statuses = Awaited<ReturnType<ControlClient['session']['active']>>;
export declare const positiveInteger: <Fallback extends number | null>(value: ControlInput['limit'], fallback: Fallback, field: string) => number | Fallback;
interface SessionListingDependencies {
    assertSingleScope: (input: ControlInput) => void;
    resolveReadDirectory: (input: ControlInput, contextDirectory: ControlInput['directory']) => Promise<string | null | undefined>;
    readSessionWorkSettings: () => Promise<{
        enabled: boolean;
        pinnedInWork: boolean;
        doneHint: boolean;
    }>;
    getClient: (directory?: string | null) => Promise<ControlClient>;
    activeSessions: (client: ControlClient) => Promise<Statuses>;
    asPublicStatus: (statuses: Statuses, sessionID: string | undefined) => Promise<PublicSessionStatus>;
    withArchiveEntry: (session: SessionInfo) => Promise<ListedSessionRecord>;
    isHiddenSession: (id: string | null, record?: ListedSessionRecord) => boolean;
    workMembership: ReturnType<typeof createWorkMembership>;
    assertSessionExists: (client: ControlClient, sessionID: string) => Promise<ListedSessionRecord>;
    sessionService: Pick<ReturnType<typeof createOpenChamberSessionService>, 'archive'>;
    updateSessionMetadata: SessionReportDependencies['updateSessionMetadata'];
    boundWaits: {
        readWork: NonNullable<SessionReportDependencies['readWork']>;
        boundWait: (sessionId: string) => WatchedItem[] | null;
    } | null;
}
export declare const createSessionListing: ({ assertSingleScope, resolveReadDirectory, readSessionWorkSettings, getClient, activeSessions, asPublicStatus, withArchiveEntry, isHiddenSession, workMembership, assertSessionExists, sessionService, updateSessionMetadata, boundWaits, }: SessionListingDependencies) => {
    execute: (action: string, input: ControlInput, contextDirectory: ControlInput['directory'], contextSessionId: string | undefined) => Promise<{
        sessions: ListedSession[];
        limit: number;
        cursor: string | null | undefined;
        directory: string | null | undefined;
        archived: string;
    }> | Promise<{
        sessionId: string;
        archived: boolean;
        stopped?: undefined;
    } | {
        sessionId: string;
        stopped: boolean;
        archived?: undefined;
    }> | Promise<{
        accepted: boolean;
        state: "done" | "failed" | "needs-decision" | "waiting";
        waitingOn: string[];
        note: string;
    } | {
        waitingOn?: undefined;
        accepted: boolean;
        state: "done" | "failed" | "needs-decision" | "waiting";
        note: string;
    }>;
};
export {};
