import type { RemoteOwner } from '../session-lineage.js';
import type { SessionCreateInput, SessionInfo } from '@opencode/client';
import type { AcceptedOpenCodeClient } from './opencode-client-contract.js';
export declare const OPERATOR_CHILD_NOTE_SOURCE = "openchamber-operator-child";
export declare const OPERATOR_CHILD_RULES: ({
    action: string;
    resource: string;
    effect: 'deny';
} | {
    action: string;
    resource: string;
    effect: 'allow';
})[];
export declare const OPERATOR_CHILD_STATUS_NOTE: string;
export declare const withoutOperatorChildRules: (permissions: SessionCreateInput['permissions']) => {
    readonly action: string;
    readonly resource: string;
    readonly effect: "allow" | "deny" | "ask";
}[];
export declare const operatorChildMetadata: (parentSessionId: string) => {
    kind: string;
    parentID: string;
};
export interface CreateSessionOptions {
    indexCreated?: ((session: SessionInfo) => void) | undefined;
    client: AcceptedOpenCodeClient;
    directory: string;
    title?: string;
    titleByUser?: boolean;
    startedByExtension?: string | null;
    operatorParentId?: string | null;
    authority?: string | undefined;
    remoteOwner?: RemoteOwner | null;
    remoteHubLabel?: string | null;
    chosenByAuto?: true;
    lead?: boolean;
    model?: {
        providerID: string;
        modelID: string;
    } | null;
    variant?: string | null;
}
export declare const createSession: ({ client, directory, title, titleByUser, startedByExtension, operatorParentId, authority, remoteOwner, remoteHubLabel, chosenByAuto, lead, model, variant }: CreateSessionOptions) => Promise<string>;
export declare const remoteChildPlaceNote: ({ directory, hubLabel }: {
    directory: string;
    hubLabel: string;
}) => string;
export declare const admitOperatorChildNote: (client: AcceptedOpenCodeClient, sessionID: string, parentSessionId: string, remotePlace?: {
    directory: string;
    hubLabel: string;
} | null) => Promise<void>;
