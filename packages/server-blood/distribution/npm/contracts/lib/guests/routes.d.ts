import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
import { registerGuestAvailabilityRoutes } from './availability-routes.js';
import { guestMarks } from './marks.js';
import { registerGuestWorkflowReads } from './workflow-reads.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';
import type { GuestGitAccounts } from './clone.js';
declare const generateBodySchema: z.ZodObject<{
    prompt: z.ZodString;
    system: z.ZodOptional<z.ZodString>;
    maxOutputTokens: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>;
export declare const requestOrigin: (req: Pick<Request, 'headers' | 'secure'>) => string | null;
export type GuestDeactivation = {
    guestId: string;
    guestName: string;
    removed?: boolean;
};
export declare const settleGuestDeactivationListeners: (listeners: {
    name: string;
    listener: (event: GuestDeactivation) => void;
}[]) => (event: GuestDeactivation) => Promise<void>;
export type GuestRoutesOptions = {
    openchamberDataDir: string;
    openchamberVersion?: string;
    resolveGitBinaryForSpawn: () => string;
    gitAccounts?: GuestGitAccounts;
    resolveOptionalProjectDirectory: (req: Request) => Promise<{
        directory: string | null;
    }> | {
        directory: string | null;
    };
    getSmallModelService: () => Promise<{
        generateSmallModelText: (input: z.infer<typeof generateBodySchema> & {
            directory: string | undefined;
            preferredProviderID: string | undefined;
            preferredModelID: string | undefined;
        }) => Promise<{
            text: string;
        }>;
    }>;
    onGuestDeactivated?: (event: GuestDeactivation) => void;
    onGuestActivated?: (event: {
        guestId: string;
    }) => void;
    onGuestsChanged?: () => void;
    onPluginOptionsChanged?: (guestId: string) => void;
    watchFolderInstalls?: boolean;
    surfaceViewerHeaders?: (guestId: string, viewerId: string) => Record<string, string> | null;
    trackers?: TrackerRegistry | null;
    pluginSecretVault?: PluginSecretVault | undefined;
    opencodePlugins?: {
        delivery: () => string;
        supportsSecrets?: (() => boolean | null) | undefined;
        readGlobalEntries: () => {
            path: string;
            targets: string[];
        };
        addGlobalEntry: (directory: string) => {
            path: string;
            added: boolean;
        };
        refreshManagedConfig?: (() => Promise<{
            updated: boolean;
        }>) | undefined;
    };
    marks?: typeof guestMarks;
    guestNotifier?: Parameters<typeof registerGuestAvailabilityRoutes>[1]['guestNotifier'];
    workflowReads?: Omit<Parameters<typeof registerGuestWorkflowReads>[1], 'loadGuest'> | undefined;
};
export declare const registerGuestRoutes: (app: Application, { openchamberDataDir, openchamberVersion, resolveGitBinaryForSpawn, gitAccounts, resolveOptionalProjectDirectory, getSmallModelService, onGuestDeactivated, onGuestActivated, onGuestsChanged, onPluginOptionsChanged, watchFolderInstalls, surfaceViewerHeaders, trackers, opencodePlugins, pluginSecretVault, marks, guestNotifier, workflowReads, }: GuestRoutesOptions) => {
    stopPackageWatch: () => void | undefined;
};
export {};
