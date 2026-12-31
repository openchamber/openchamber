import type { IncomingHttpHeaders } from 'http';
type AddressRequest = {
    ip?: string | undefined;
    headers?: IncomingHttpHeaders | undefined;
    socket?: {
        remoteAddress?: string | null | undefined;
    } | undefined;
};
export declare const isForwardingHeader: (name: string) => boolean;
export declare const isLoopbackHostHeader: (value: string | undefined) => boolean;
export declare const isSameMachineRequest: (req: AddressRequest) => boolean;
export declare const isSecureOrLocalConnection: (req: AddressRequest & {
    socket?: {
        encrypted?: boolean;
    } | undefined;
}) => boolean;
export declare const rateLimitKey: (req: AddressRequest, noIpFallback: string) => string;
export {};
