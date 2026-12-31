import type { Application } from '../shared/http-contracts.js';
import type { TrackerRegistry } from '../trackers/tracker-contract.js';
import type { InstalledGuest } from './catalog.js';
type Options = {
    authPath: string;
    loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
    trackers: TrackerRegistry | null;
};
export declare const registerExtensionSettingsRoute: (app: Application, { authPath, loadGuest, trackers }: Options) => void;
export {};
