import type { JsonValue } from '../event-stream/contracts.js';
export declare const NODES_ROOT = "/nodes";
export declare const SESSION_ID_ROUTE: RegExp;
export interface NodePath {
    nodeId: string;
    path: string;
}
export declare const nodeKeyOf: (nodeId: string, machinePath: string) => string;
export declare const parseNodeKey: (value: string) => NodePath | null;
export declare const isUnderNodesRoot: (value: string) => boolean;
export declare const isSpaceKey: (value: string) => boolean;
export declare const refuseNodeDirectory: (candidate: string) => "A directory under /nodes/ belongs to another machine and is named in the query or the directory header of a request to it" | null;
export declare const createProjectIdFromKey: (projectPath: string) => string;
export declare const keyOnNode: (nodeId: string, value: string) => string;
export declare const adaptSessionRecord: (nodeId: string, record: JsonValue) => JsonValue;
export declare const adaptEventPayload: (nodeId: string, payload: JsonValue) => JsonValue;
export declare const eventDirectoryOf: (payload: JsonValue) => string;
