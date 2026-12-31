export type BoundedResponseBytes = {
    tooLarge: false;
    bytes: Buffer;
} | {
    tooLarge: true;
};
export type BoundedResponseText = {
    tooLarge: false;
    text: string;
} | {
    tooLarge: true;
};
export declare const readBoundedResponseBytes: (response: Response, maxBytes: number) => Promise<BoundedResponseBytes>;
export declare const readBoundedResponseText: (response: Response, maxBytes: number) => Promise<BoundedResponseText>;
