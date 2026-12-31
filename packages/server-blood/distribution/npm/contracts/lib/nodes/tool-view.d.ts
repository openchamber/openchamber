import type { SseWriter } from '../notifications/contracts.js';
import type { BrowserEventClient } from '../browser-control/preferred-client.js';
import type { Application } from '../shared/http-contracts.js';
export declare const registerToolView: (client: SseWriter, sessionId: string, hub: string) => () => void;
export declare const grantViewedPlan: <Payload>(client: SseWriter, payload: Payload) => {
    type: string;
    properties: {
        projectId: string;
        planId: string;
        title: string;
        directory: string;
        sessionId: string;
        grant: `${string}-${string}-${string}-${string}-${string}`;
    };
} | null;
export declare const registerViewedPlanRoute: (app: Application, read: (projectId: string, planId: string) => Promise<{
    raw: string;
} | null>) => void;
export declare const acceptsToolViewEvent: <Payload>(client: SseWriter | BrowserEventClient, payload: Payload) => boolean;
