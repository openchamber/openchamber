interface RedactionOptions {
    secrets?: (string | undefined)[];
    maxChars?: number;
}
export declare function redactGitText<Value>(value: Value, { secrets, maxChars }?: RedactionOptions): string;
export declare function createGitRedactor({ secrets, maxChars }?: RedactionOptions): Readonly<{
    error: <Value>(error: Value, fallback?: string) => string;
}>;
export {};
