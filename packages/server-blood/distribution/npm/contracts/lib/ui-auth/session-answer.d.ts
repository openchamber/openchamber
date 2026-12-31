import type { ClientInput, CreatedClient, RemoteClient } from '../client-auth/contracts.js';
import { type GetServerId, type ServerIdentity } from '../server-frame/server-identity.js';
export interface SessionAnswerInput extends ClientInput {
    issueClientToken?: unknown;
    clientLabel?: unknown;
}
interface SessionAnswer extends ServerIdentity {
    authenticated: true;
    clientToken?: string;
    client?: RemoteClient;
}
interface SessionAnswerDependencies {
    clientAuthController: {
        createClient?: (input: ClientInput) => Promise<CreatedClient>;
    } | null;
    getServerId: GetServerId;
}
export declare const createSessionAnswer: ({ clientAuthController, getServerId }: SessionAnswerDependencies) => (body: SessionAnswerInput | undefined, ttlMs: number, authMethod: 'password' | 'passkey') => Promise<SessionAnswer>;
export {};
