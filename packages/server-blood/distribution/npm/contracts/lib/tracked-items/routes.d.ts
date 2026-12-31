import type { Application } from '../shared/http-contracts.js';
import type { createTrackedItemsService } from './service.js';
export declare function registerTrackedItemsRoutes(app: Application, { service }: {
    service: Pick<ReturnType<typeof createTrackedItemsService>, 'ready' | 'setInterest' | 'setPresence' | 'refresh'>;
}): void;
