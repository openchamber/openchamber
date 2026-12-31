export declare const isInsecureHttpOrigin: (origin: string) => boolean;
export declare function normalizeOriginInstance(value: string | undefined, { label, privateHttp }: {
    label: string;
    privateHttp?: boolean;
}): string;
export declare function ownedOriginInstance({ host, port, knownInstances }: {
    host: string;
    port?: number;
    knownInstances: string[];
}): string | null;
