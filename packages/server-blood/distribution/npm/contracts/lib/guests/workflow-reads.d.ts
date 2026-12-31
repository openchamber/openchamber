import type { Application } from '../shared/http-contracts.js';
import type { WorkflowServices } from '../workflows/services.js';
import type { InstalledGuest } from './catalog.js';
type GuestWorkflowDependencies = {
    loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
    resolveSessionDirectory: (sessionId: string) => Promise<string | null>;
    resolveProjectId: (directory: string) => Promise<string | null>;
    list: WorkflowServices['list'];
    isEnabled: () => Promise<boolean>;
};
export declare const registerGuestWorkflowReads: (app: Application, deps: GuestWorkflowDependencies) => void;
export {};
