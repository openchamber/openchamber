type RemoteTransport = 'ssh' | 'other';
interface ParsedRemoteUrl {
    host: string;
    path: string;
    transport: RemoteTransport;
}
export declare const KNOWN_FORGE_HOSTS: ReadonlySet<string>;
export declare const parseRemoteUrl: (value: string) => ParsedRemoteUrl | null;
export declare const normalizeRemoteUrl: (value: string, { hostName }?: {
    hostName?: string;
}) => string | null;
export {};
