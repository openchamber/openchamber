import { type SessionActivityOptions } from '../opencode/session-activity.js';
import type { ManagedOpenCodeLaunch } from '../opencode/launch-contract.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { MoveSessionAccess } from './move-participant.js';
export declare function createOpenCodeMoveAccess(options: SessionActivityOptions & {
    queue: {
        load: () => Promise<void>;
        sessionSnapshot: (id: string) => {
            items: readonly object[];
            sendingId: string | null;
        };
    };
    hasPendingRequests: (id: string) => boolean;
    hasPendingSharedPage: (id: string) => Promise<boolean>;
    readMetadata: (id: string) => Promise<SessionMetadata | null | undefined>;
    ownsOpenCode: () => boolean;
    getManagedLaunch: () => ManagedOpenCodeLaunch | null;
}): Pick<MoveSessionAccess, 'openCode' | 'assertIdle' | 'prepareImportDurability'>;
