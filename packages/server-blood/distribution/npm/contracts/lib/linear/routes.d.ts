import { type ActiveTunnelReader, type PublicSessionOriginResolver } from '../trackers/session-origin.js';
import type { Application } from '../shared/http-contracts.js';
export declare function registerLinearRoutes(app: Application, { resolvePublicSessionOrigin, getActiveTunnel }?: {
    resolvePublicSessionOrigin?: PublicSessionOriginResolver | undefined;
    getActiveTunnel?: ActiveTunnelReader | undefined;
}): void;
