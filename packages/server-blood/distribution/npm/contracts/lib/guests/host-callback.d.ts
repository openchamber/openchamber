type CallbackAnswer = {
    status: number;
    body: unknown;
    close?: true;
};
export type HostCallbackRoute = {
    refusal: (bearer: string) => CallbackAnswer | null;
    serve: (request: {
        bearer: string;
        body: unknown;
    }) => Promise<CallbackAnswer>;
};
export declare const setHostCallbackRoute: (path: string, route: HostCallbackRoute) => () => void;
export declare const hostCallbackUrl: () => Promise<string>;
export declare const stopHostCallbackListener: () => Promise<void>;
export {};
