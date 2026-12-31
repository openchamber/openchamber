import type { OpenCodeConfigLayer } from './config-files.js';
import type { McpEntity } from './config-v2-contracts.js';
export declare function publicMachineMcp(entry: McpEntity & {
    name: string;
    scope: string;
}): {
    name: string;
    type: "local" | "remote";
    scope: string;
    disabled: boolean | undefined;
    protocol: import("./config-v2-contracts.js").McpProtocol | undefined;
    timeout: import("./config-v2-contracts.js").McpTimeout | undefined;
    codemode: boolean | undefined;
    pool: boolean | undefined;
    oauth: boolean | undefined;
};
export declare function machineMcpUpdate(existing: McpEntity, input: OpenCodeConfigLayer): OpenCodeConfigLayer;
