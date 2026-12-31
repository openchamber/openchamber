import type { HubCaller } from '../node-self/routes.js';
import type { HubStanding } from '../client-auth/hub-clients.js';
interface AgentToolGateDependencies {
    readSettingsFromDiskMigrated: () => Promise<{
        agentScheduleToolEnabled?: unknown;
        agentControlToolEnabled?: unknown;
    } | null>;
}
export declare const createAgentToolGate: ({ readSettingsFromDiskMigrated }: AgentToolGateDependencies) => {
    assertOn: (action: string) => Promise<void>;
    hubSave: (action: string, { hubCaller, hubStanding }: {
        hubCaller?: HubCaller;
        hubStanding?: () => Promise<HubStanding>;
    }) => {
        fromHub: boolean;
        recheck: () => Promise<void>;
    } | {
        fromHub?: undefined;
        recheck?: undefined;
    };
};
export {};
