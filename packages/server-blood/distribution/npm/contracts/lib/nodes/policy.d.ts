import type { JsonValue } from '../event-stream/contracts.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
export declare const HOST_ONLY_ROUTES: readonly string[];
export declare const READ_ONLY_ROUTES: readonly string[];
export declare const REFUSED_ACROSS_BOUNDARY_ROUTES: readonly string[];
export declare const LOCAL_DESKTOP_ROUTES: readonly string[];
export declare const machineUpdatePath: (method: string, pathname: string) => string | null;
export declare const isMachineSignInRoute: (method: string, pathname: string) => boolean;
export declare const isProviderToggle: (method: string, pathname: string) => boolean;
export declare const marksHubRoute: (method: string, pathname: string) => boolean;
export declare const isClassifierWrite: (method: string, pathname: string) => boolean;
export declare const isMachineProviderSetup: (method: string, pathname: string) => boolean;
export declare const isQuotaRoute: (pathname: string) => boolean;
export declare const isQuotaGiftReset: (method: string, pathname: string) => boolean;
export declare const isQuotaLimitReset: (method: string, pathname: string) => boolean;
export declare const isPluginContentWrite: (method: string, pathname: string) => boolean;
export interface NodeRouteRefusal {
    status: number;
    code: string;
    message: string;
}
export declare const INTERNAL_NODE_REFUSAL: NodeRouteRefusal;
export declare function machineReadPath(method: string, pathname: string): string | null;
export declare function squadArtifactRefusal(action: JsonValue | undefined, input: JsonValue | ControlInput | undefined): NodeRouteRefusal | null;
export declare const classifyNodeRoute: (method: string, pathname: string) => NodeRouteRefusal | null;
