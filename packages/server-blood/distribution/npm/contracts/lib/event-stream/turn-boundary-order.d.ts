import type { JsonValue } from './contracts.js';
export type StaleTurnBoundaryCheck = (payload: JsonValue) => boolean;
export declare function createTurnBoundaryOrder(): StaleTurnBoundaryCheck;
