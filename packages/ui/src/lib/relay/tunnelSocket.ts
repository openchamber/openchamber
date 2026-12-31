// The Blood npm bridge imports these, so they live outside the browser tunnel client.
export const textEncoder = new TextEncoder();
export const textDecoder = new TextDecoder();
export const toError = (value: unknown): Error => (value instanceof Error ? value : new Error(String(value)));
export const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');
