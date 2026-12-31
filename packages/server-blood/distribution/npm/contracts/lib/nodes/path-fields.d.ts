import type { JsonValue } from '../event-stream/contracts.js';
export declare const ROUTING_QUERY_FIELDS: readonly string[];
export declare const QUERY_PATH_FIELDS: readonly string[];
export interface BodyPathRoute {
    method: string;
    pattern: RegExp;
    fields: readonly string[];
}
export declare const BODY_PATH_FIELDS: readonly BodyPathRoute[];
export declare const bodyRouteOf: (method: string, pathname: string) => BodyPathRoute | null;
export type PathTranslation = {
    ok: true;
    value: string;
} | {
    ok: false;
};
export declare const machinePathFor: (nodeId: string, value: string) => PathTranslation;
export declare const translateQuery: (nodeId: string, params: URLSearchParams) => boolean;
export declare const translateBody: (nodeId: string, route: BodyPathRoute, body: JsonValue) => {
    ok: true;
    body: JsonValue;
} | {
    ok: false;
};
