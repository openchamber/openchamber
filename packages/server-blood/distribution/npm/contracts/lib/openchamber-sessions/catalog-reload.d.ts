import type { ModelInfo } from '@opencode/client';
import type { AcceptedOpenCodeClient } from './opencode-client-contract.js';
export declare const mayBeReloading: (models: readonly ModelInfo[], providerID: string) => boolean;
export declare const readCatalogListing: (client: AcceptedOpenCodeClient, models: readonly ModelInfo[], lists: (models: readonly ModelInfo[]) => boolean, retryEmpty?: boolean) => Promise<readonly ModelInfo[]>;
