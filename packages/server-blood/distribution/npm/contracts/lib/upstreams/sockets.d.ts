import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { UpstreamFailure } from './contracts.js';
export declare const DEV_TUNNEL_PATH = "/api/dev-tunnel";
export declare const refuseUpgrade: <Status, Code, Message>(socket: Duplex, status: Status, code: Code, message: Message) => void;
export declare function createUpgradeAuthorizer({ uiAuthController, isRequestOriginAllowed }: {
    uiAuthController: ReturnType<typeof createUiAuth> | null;
    isRequestOriginAllowed: RequestOriginChecker;
}): (req: IncomingMessage, innerPath: string) => Promise<UpstreamFailure | null>;
export declare function createSocketTracker<Entry>(): {
    count: (id: string) => number;
    track(id: string, entry: Entry): void;
    untrack(id: string, entry: Entry): void;
    all: () => Entry[];
    clear: () => void;
};
