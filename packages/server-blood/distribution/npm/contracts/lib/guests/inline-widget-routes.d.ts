import type { Application } from '../shared/http-contracts.js';
import type { InstalledGuest } from './catalog.js';
import type { proxyGuestServiceRequest } from './service.js';
type InlineWidgetRoutesOptions = {
    persistPath: string;
    loadGuest: (id: string | undefined) => Promise<InstalledGuest | null>;
    panelIdleStopMs: number;
    callService?: typeof proxyGuestServiceRequest;
};
export declare const registerInlineWidgetRoutes: (app: Application, { persistPath, loadGuest, panelIdleStopMs, callService }: InlineWidgetRoutesOptions) => void;
export {};
