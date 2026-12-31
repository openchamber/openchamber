import type { NodesHost } from '../nodes/host.js';
import type { JsonValue } from '../shared/json-values.js';
export type RequestNode = NodesHost['request'];
export interface NodeJsonAnswer {
    status: number;
    body: JsonValue;
}
export declare const callNodeJson: (requestNode: RequestNode, nodeId: string, method: string, path: string, body?: JsonValue, { timeoutMs, answerLimit }?: {
    timeoutMs?: number;
    answerLimit?: number | undefined;
}) => Promise<NodeJsonAnswer>;
export declare const answerError: (answer: NodeJsonAnswer) => string;
export declare const answerCode: (answer: NodeJsonAnswer) => string;
