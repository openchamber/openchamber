import type { AcceptedOpenCodeClient } from './opencode-client-contract.js';
import type { createSessionArchive } from './session-archive.js';
export declare const restoreAfterSend: (client: AcceptedOpenCodeClient, sessionArchive: Pick<ReturnType<typeof createSessionArchive>, 'archivedAt' | 'unarchive'>, sessionID: string, senderSessionId: string | null) => Promise<boolean>;
