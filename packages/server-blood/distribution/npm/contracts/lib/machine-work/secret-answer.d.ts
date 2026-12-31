import type { HubCaller } from '../node-self/routes.js';
import { type PrepareMachineFileSeal } from '../nodes/file-sealing.js';
import type { createOpenChamberControlService } from '../openchamber-control/service.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { type RequestNode } from './node-call.js';
export declare const MACHINE_SECRET_ROUTE = "/api/openchamber/node/secret";
export declare const SECRETS_BLOCKED_ERROR = "The administrator keeps secrets on the computer they are typed on. Answer this card in the OpenChamber window on the machine running this session.";
export declare const INSECURE_CONNECTION_ERROR = "This window reaches the hub over plain HTTP from another computer. Open the hub over HTTPS or on the hub computer itself, or answer this card on the machine running this session.";
export declare const secretAnswerPurpose: (sessionId: string, callId: string) => string;
type SecretService = Pick<ReturnType<typeof createOpenChamberControlService>, 'secretFields' | 'isSecretWaiting' | 'answerSecret' | 'forgetSavedSecret'>;
type LiveMachine = {
    reach: string;
    status: {
        capabilities: readonly string[];
    } | null;
};
export declare function registerHubSecretRoutes(app: Application, express: ExpressFactory, { requestNode, prepareMachineFileSeal, knownNodes, liveOf, demandStatus, hubOf, logger }: {
    requestNode: RequestNode;
    prepareMachineFileSeal: PrepareMachineFileSeal;
    knownNodes: () => Promise<readonly {
        id: string;
        name: string;
    }[]>;
    liveOf: (nodeId: string) => LiveMachine;
    demandStatus: (nodeId: string, timeoutMs: number) => Promise<LiveMachine['status']>;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    logger?: Pick<Console, 'warn'>;
}): void;
export declare function registerMachineSecretRoutes(app: Application, express: ExpressFactory, { secrets, hubOf, openSealed }: {
    secrets: SecretService;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    openSealed: (sealed: string, purpose: string) => Promise<JsonValue>;
}): void;
export {};
