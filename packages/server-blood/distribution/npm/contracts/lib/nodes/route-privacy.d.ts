import type { NodeRoute } from './registry.js';
export declare const INSECURE_FILE_ROUTE = "Files go only over HTTPS, SSH or the relay. The machine is reached over plain HTTP right now.";
export declare function routeCarriesSecrets(route: NodeRoute | null | undefined): boolean;
