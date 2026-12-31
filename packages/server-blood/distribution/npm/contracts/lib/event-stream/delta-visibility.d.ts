import type { JsonValue } from './contracts.js';
export type DeltaVisibility = 'now' | 'held' | 'reasoning';
export declare const createDeltaVisibility: () => (payload: JsonValue) => DeltaVisibility;
