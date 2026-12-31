interface FailureFields {
    message?: unknown;
    code?: unknown;
    details?: unknown;
    execFailed?: unknown;
    status?: unknown;
}
export declare function failureProperty(cause: unknown, key: keyof FailureFields): FailureFields[typeof key];
export declare function requiredFailureProperty(cause: unknown, key: keyof FailureFields): FailureFields[typeof key];
export {};
