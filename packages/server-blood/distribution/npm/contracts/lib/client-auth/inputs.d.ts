import type { StoreDependencies, StoredInput, StoreInput } from './contracts.js';
export declare const isString: (value: unknown) => value is string;
export declare const isStoredInput: (value: unknown) => value is StoredInput;
export declare const isStoreInput: (value: unknown) => value is StoreInput;
export declare const isInputArray: (value: unknown) => value is unknown[];
export declare const hasChmod: (value: StoreDependencies['fsPromises']) => value is StoreDependencies['fsPromises'] & {
    chmod: NonNullable<StoreDependencies['fsPromises']['chmod']>;
};
export declare const normalizeOptionalString: (value: string | null | undefined) => string | null;
export declare const normalizeTimestamp: (value: string | null | undefined) => string | null;
export declare const safeJsonParse: (raw: string) => StoreInput | null;
export declare const constantTimeEqual: (left: string, right: string, crypto: StoreDependencies['crypto']) => boolean;
