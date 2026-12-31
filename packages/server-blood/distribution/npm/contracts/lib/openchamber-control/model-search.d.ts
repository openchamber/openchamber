import type { ControlClient } from './opencode-client.js';
import type { ControlInput } from './contracts.js';
interface ModelSettings {
    favoriteModels?: unknown;
    recentModels?: unknown;
    hiddenModels?: unknown;
}
export declare const modelPreferences: (settings: (ModelSettings & {
    defaultModel?: unknown;
    defaultVariant?: unknown;
    defaultAgent?: unknown;
}) | null) => {
    defaultModel: string | null;
    defaultVariant: string | null;
    defaultAgent: string | null;
    favoriteModels: {
        providerID: string;
        modelID: string;
    }[];
    recentModels: {
        providerID: string;
        modelID: string;
    }[];
};
export declare const createModelSearch: ({ getClient, readSettings }: {
    getClient: (directory: string) => Promise<ControlClient>;
    readSettings: () => Promise<ModelSettings | null>;
}) => (input: ControlInput, contextDirectory: ControlInput['directory']) => Promise<{
    models: {
        id: string;
        name: string;
        provider: string;
        preference: string | undefined;
        released: number;
        variants: string[];
        cost: import("@opencode/client").ModelCost[];
        status: "active" | "alpha" | "beta" | "deprecated";
    }[];
    total: number;
    next: number | null;
}>;
export {};
