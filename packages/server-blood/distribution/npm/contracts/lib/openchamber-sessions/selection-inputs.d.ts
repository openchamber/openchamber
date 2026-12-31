import { parseModelSelection } from '../opencode/config-v2.js';
import type { AcceptedOpenCodeClient } from './opencode-client-contract.js';
interface SelectionInputDependencies<Settings> {
    client: AcceptedOpenCodeClient;
    readSettingsFromDiskMigrated: () => Promise<Settings>;
}
interface SelectionConfig {
    defaultAgent: string | null;
    defaultModel: ReturnType<typeof parseModelSelection>;
}
export declare const fetchSelectionInputs: <Settings>({ client, readSettingsFromDiskMigrated }: SelectionInputDependencies<Settings>) => Promise<{
    settings: Awaited<Settings>;
    models: never[] | import("@opencode/client").ModelInfo[];
    agents: import("@opencode/client").AgentInfo[] | null;
    config: null;
    notReadyReason: string | null;
} | {
    settings: Awaited<Settings>;
    models: never[] | import("@opencode/client").ModelInfo[];
    agents: import("@opencode/client").AgentInfo[] | null;
    config: SelectionConfig;
    notReadyReason: string | null;
}>;
export {};
