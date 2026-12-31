import type { JsonValue, SessionRecords } from './contracts.js';
export declare const isString: (value: unknown) => value is string;
export declare const isNumber: (value: unknown) => value is number;
export declare const isJsonObject: (value: unknown) => value is {
    [key: string]: JsonValue | undefined;
};
export declare const isSessionRecords: (value: JsonValue | undefined) => value is SessionRecords;
export declare const hasStatusCode: (value: unknown) => value is {
    statusCode: number;
};
export declare const hasErrorMessage: (value: unknown) => value is {
    message?: unknown;
};
export interface NotificationFailure {
    cause?: unknown;
    code?: unknown;
    message?: unknown;
    name?: unknown;
    status?: unknown;
}
export declare const hasErrorProperties: (value: unknown) => value is NotificationFailure;
export declare const isIncludesMessage: (value: unknown) => value is {
    includes: CallableFunction;
};
export declare const isRequestBodyObject: (value: unknown) => value is {
    [key: string]: unknown;
};
