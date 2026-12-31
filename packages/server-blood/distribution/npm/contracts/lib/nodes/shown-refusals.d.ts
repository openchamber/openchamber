import type { WebSocket } from '../shared/websocket-contracts.js';
import type { UpstreamFailure } from '../upstreams/contracts.js';
export declare const refusalPage: (request: Buffer, message: string) => Buffer<ArrayBuffer> | null;
export declare const showInTerminal: (client: WebSocket, { code, message }: UpstreamFailure, isOver: () => boolean) => void;
export declare const showInPreview: (client: WebSocket, { code, message }: UpstreamFailure) => void;
