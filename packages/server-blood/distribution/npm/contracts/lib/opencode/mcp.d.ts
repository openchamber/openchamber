import type { OpenCodeConfigLayer } from './config-files.js';
declare function listMcpConfigs(workingDirectory: string | null): {
    type: 'local' | 'remote';
    command?: string[];
    cwd?: string;
    environment?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    oauth?: import("./config-v2-contracts.js").McpOAuth | false;
    disabled?: boolean;
    codemode?: boolean;
    pool?: boolean;
    timeout?: import("./config-v2-contracts.js").McpTimeout;
    protocol?: import("./config-v2-contracts.js").McpProtocol;
    name: string;
    scope: "project" | "user";
    sectionKey: string | null;
    legacy: boolean;
}[];
declare function getMcpConfig(name: string, workingDirectory: string | null): {
    type: 'local' | 'remote';
    command?: string[];
    cwd?: string;
    environment?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    oauth?: import("./config-v2-contracts.js").McpOAuth | false;
    disabled?: boolean;
    codemode?: boolean;
    pool?: boolean;
    timeout?: import("./config-v2-contracts.js").McpTimeout;
    protocol?: import("./config-v2-contracts.js").McpProtocol;
    name: string;
    scope: "project" | "user";
    sectionKey: string | null;
    legacy: boolean;
} | null;
declare function createMcpConfig(name: string, mcpConfig: OpenCodeConfigLayer | null | undefined, workingDirectory: string | null, scope?: string): {
    path: string;
};
declare function updateMcpConfig(name: string, updates: OpenCodeConfigLayer | null | undefined, workingDirectory: string | null): {
    path: string;
};
declare function deleteMcpConfig(name: string, workingDirectory: string | null): {
    path: string;
};
export { listMcpConfigs, getMcpConfig, createMcpConfig, updateMcpConfig, deleteMcpConfig, };
