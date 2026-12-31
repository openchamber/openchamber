export declare const createHeldSse: (write: (text: string) => void) => {
    push(chunk: string | Uint8Array): void;
    end(): void;
};
