import type { Application } from '../shared/http-contracts.js';
import type { findInstalledGuest } from './catalog.js';
import type { GuestGitAccounts } from './clone.js';
export type GuestUpdateErrorResponse = {
    error: string;
    required?: string;
};
export declare const registerGuestUpdateRoutes: (app: Application, { persistPath, openchamberVersion, resolveGitBinaryForSpawn, gitAccounts, loadGuest, packageChanged, }: {
    persistPath: string;
    openchamberVersion: string | undefined;
    resolveGitBinaryForSpawn: () => string;
    gitAccounts: GuestGitAccounts | undefined;
    loadGuest: (id: string | undefined) => ReturnType<typeof findInstalledGuest>;
    packageChanged: (guestId: string) => Promise<void>;
}) => void;
