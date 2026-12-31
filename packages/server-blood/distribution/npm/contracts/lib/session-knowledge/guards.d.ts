import type { OpenChamberMetadata, SessionMetadata, StoredPins } from './contracts.js';
export declare const isSessionMetadata: (value: unknown) => value is SessionMetadata;
export declare const isOpenChamberMetadata: (value: unknown) => value is OpenChamberMetadata;
export declare const isStoredPins: (value: unknown) => value is StoredPins;
export declare const isNonEmptyString: (value: unknown) => value is string;
export declare const hasMessage: (value: unknown) => value is {
    message: unknown;
};
