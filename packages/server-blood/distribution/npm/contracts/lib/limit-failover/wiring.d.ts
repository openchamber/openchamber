import { createModelSwitchOwnerNotice } from './owner-notice.js';
import { type LimitFailoverDependencies } from './runtime.js';
interface LimitFailoverOptions extends LimitFailoverDependencies {
    broadcastUiEvent: NonNullable<LimitFailoverDependencies['broadcastUiEvent']>;
    openCodeClient: Parameters<typeof createModelSwitchOwnerNotice>[0];
}
export declare const createLimitFailover: ({ openCodeClient, broadcastUiEvent, ...options }: LimitFailoverOptions) => {
    pluginDirectory: string;
    materializePlugin: (targetDir?: string) => Promise<string>;
    decide: (report: import("./policy.js").LimitReport) => Promise<import("./runtime.js").LimitFailoverDecision>;
    settle: (ticketID: string, applied: boolean, borrowed?: boolean) => boolean;
    withAccountWrite: <Result>(run: () => Promise<Result>) => Promise<Result>;
    noteAccountSwitch: (credentialID: string) => void;
    registerRoutes: (app: import("../shared/http-contracts.js").Application, express: Pick<import("../shared/http-contracts.js").ExpressFactory, 'json'>) => void;
};
export {};
