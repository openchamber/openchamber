import fs from 'node:fs/promises';
import type { ManagedPluginEntry } from '../opencode/managed-plugin-config.js';
import type { GuestRecord } from './contracts.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';
export declare const EXTENSION_AUTHORING_COMMAND = "new-extension";
export declare const describeExtensionBlocks: (guests: GuestRecord[]) => string;
type AgentContextOptions = {
    instructions: {
        forDirectory: (directory: string | null, guestIds: Set<string>) => Promise<Array<{
            guestId: string;
            text: string;
        }>>;
    };
    fsPromises?: Pick<typeof fs, 'realpath' | 'stat' | 'readFile'>;
    pluginSecretVault?: PluginSecretVault;
} & ({
    persistPath: string;
    listGuests?: never;
} | {
    listGuests: () => Promise<GuestRecord[]>;
    persistPath?: never;
});
export declare const createGuestAgentContext: ({ listGuests, persistPath, instructions, fsPromises, pluginSecretVault }: AgentContextOptions) => {
    instructionText: (directory: string | null) => Promise<string | null>;
    skillDirectories: () => Promise<string[]>;
    pluginDirectories: () => Promise<string[]>;
    pluginEntries: () => Promise<ManagedPluginEntry[]>;
};
export declare const materializeAuthoringSkill: ({ fsPromises, instanceDir, openchamberVersion }: {
    fsPromises: typeof fs;
    instanceDir: string;
    openchamberVersion?: string | undefined;
}) => Promise<{
    skillsRoot: string;
    command: {
        description: string;
        template: string;
    };
}>;
export {};
