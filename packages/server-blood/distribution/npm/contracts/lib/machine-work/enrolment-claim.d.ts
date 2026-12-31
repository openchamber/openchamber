import { type AccountKeysRuntime } from '../../vendor/account-core/index.js';
import type { NodeRecord } from '../nodes/registry.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { type RequestNode } from './node-call.js';
export declare const ENROLMENT_CLAIM_ROUTE = "/api/openchamber/node/account-enrolment-claim";
type Keys = Pick<AccountKeysRuntime, 'enrolmentClaim'>;
type HubCaller = {
    hub: string;
};
export declare function registerEnrolmentClaimRoute(app: Application, { express, keys, identity, hubOf, hubConsents }: {
    express: ExpressFactory;
    keys: () => Keys | null;
    identity: () => Promise<RelayIdentity>;
    hubOf: (req: Request) => Promise<HubCaller | null>;
    hubConsents: (req: Request) => Promise<boolean>;
}): void;
type ApprovingKeys = Pick<AccountKeysRuntime, 'status' | 'refresh' | 'onChannel' | 'approveVouched'>;
export interface PairedEnrolmentsDependencies {
    keys: () => ApprovingKeys | null;
    knownNodes: () => Promise<NodeRecord[]>;
    requestNode: RequestNode;
    ownServerId: () => Promise<string | null>;
    isBlocked: () => boolean;
    logger?: Pick<Console, 'warn' | 'info'>;
}
export declare function createPairedEnrolments({ keys, knownNodes, requestNode, ownServerId, isBlocked, logger }: PairedEnrolmentsDependencies): {
    start(): void;
    stop(): void;
    run: () => void;
    idle: () => Promise<void>;
};
export {};
