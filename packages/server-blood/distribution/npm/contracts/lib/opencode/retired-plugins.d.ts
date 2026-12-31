import { writeConfig } from './config-files.js';
import type { OpenCodeConfigLayers } from './config-files.js';
export declare const retireReplacedPlugins: ({ readLayers, writeLayer, }?: {
    readLayers?: () => OpenCodeConfigLayers;
    writeLayer?: typeof writeConfig;
}) => string[];
interface ReplacementConnection {
    buildOpenCodeUrl: (path: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    directory: string | null;
    fetchImpl?: typeof fetch;
    retryMs?: number;
}
export declare const connectReplacementProvider: (connection: ReplacementConnection) => Promise<"already-connected" | "connected">;
export declare const RETIRED_CLAUDE_PLUGIN_KIND: {
    connected: string;
    unconnected: string;
};
export declare const retireClaudePlugin: ({ notify, ...connection }: ReplacementConnection & {
    notify: (payload: {
        kind: string;
        tag: string;
    }) => void;
}) => void;
export {};
