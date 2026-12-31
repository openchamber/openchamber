import type { Application } from '../shared/http-contracts.js';
import type { InstalledGuest } from './catalog.js';
import type { PluginSecretVault } from './plugin-secret-vault.js';
type OpenCodePluginRoutesOptions = {
    pluginOptionsPath: string;
    pluginSecretVault?: PluginSecretVault | undefined;
    loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
    announce: () => void;
    onPluginOptionsChanged: (guestId: string) => void;
    opencodePlugins: {
        delivery: () => string;
        supportsSecrets?: (() => boolean | null) | undefined;
        addGlobalEntry: (directory: string) => {
            path: string;
            added: boolean;
        };
        refreshManagedConfig?: (() => Promise<{
            updated: boolean;
        }>) | undefined;
    };
};
export declare const registerGuestOpenCodePluginRoutes: (app: Application, { pluginOptionsPath, pluginSecretVault, loadGuest, announce, onPluginOptionsChanged, opencodePlugins }: OpenCodePluginRoutesOptions) => void;
export {};
