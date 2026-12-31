import type { ItemBody } from './contracts.js';
export declare const hashItem: (hashKey: string, item: ItemBody) => string;
export declare const encodeStoredItem: (item: ItemBody) => Uint8Array;
export declare const decodeStoredItem: (bytes: Uint8Array) => ItemBody;
