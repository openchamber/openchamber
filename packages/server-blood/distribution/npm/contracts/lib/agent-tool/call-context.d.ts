import type { ControlOptions } from '../openchamber-control/service.js';
import type { AgentToolInput } from './runtime.js';
export interface AgentToolPayload {
    poolFence?: unknown;
    input?: AgentToolInput | null;
    tool?: unknown;
    contextDirectory?: unknown;
    sessionID?: unknown;
    contextSessionId?: unknown;
    callID?: unknown;
    messageID?: unknown;
}
export declare function callContext(action: string, payload: AgentToolPayload, sessionId: string | null, options: ControlOptions): {
    signal?: AbortSignal | undefined;
    contextSessionId?: string;
    contextCallId?: string;
    contextPoolFence?: string;
    contextMessageId?: string;
    startedByExtension?: string;
    secretRunAuthorized?: boolean;
    onAccepted?: () => void;
    bindWake?: (item: string) => void;
    hubCaller?: import("../node-self/routes.js").HubCaller;
    hubStanding?: () => Promise<import("../client-auth/hub-clients.js").HubStanding>;
};
