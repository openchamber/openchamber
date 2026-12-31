import { type ActiveTunnelReader, type PublicSessionOriginResolver } from './session-origin.js';
import type { Application } from '../shared/http-contracts.js';
import type { TrackerRegistry } from './tracker-contract.js';
export declare function registerTrackerRoutes(app: Application, { registry, resolvePublicSessionOrigin, getActiveTunnel }: {
    registry: TrackerRegistry;
    resolvePublicSessionOrigin?: PublicSessionOriginResolver | undefined;
    getActiveTunnel?: ActiveTunnelReader | undefined;
}): void;
