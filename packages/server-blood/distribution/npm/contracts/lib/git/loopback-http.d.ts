interface LoopbackHttpDescriptor {
    presentation?: {
        instances?: {
            allowLoopbackHttp?: boolean;
        };
    };
}
interface LoopbackHttpProviders {
    list?: () => readonly LoopbackHttpDescriptor[];
}
export declare const isLoopbackHost: (host: string | null | undefined) => boolean;
export declare const descriptorAllowsLoopbackHttp: (descriptor: LoopbackHttpDescriptor | null | undefined) => boolean;
export declare const loopbackHttpPermitted: (host: string, providers: LoopbackHttpProviders | null | undefined) => boolean;
export {};
