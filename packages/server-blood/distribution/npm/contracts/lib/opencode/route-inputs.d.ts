interface RouteInputFields {
    version?: unknown;
    error?: unknown;
    disabled?: unknown;
    providerID?: unknown;
    providerId?: unknown;
    config?: unknown;
    scope?: unknown;
    hasCredential?: unknown;
    selection?: unknown;
    enabled?: unknown;
    content?: unknown;
    expectedContent?: unknown;
}
export declare const routeInputFields: <Value>(value: Value) => (Value & RouteInputFields) | undefined;
export declare const isConfigObject: (value: unknown) => value is Record<string, unknown>;
interface RouteErrorFields {
    message?: unknown;
    stack?: unknown;
    statusCode?: unknown;
    code?: unknown;
}
export declare const optionalErrorFields: <Value>(value: Value) => (Value & RouteErrorFields) | undefined;
export declare const errorFields: <Value>(value: Value, property?: 'message' | 'stack') => Value & RouteErrorFields;
export {};
