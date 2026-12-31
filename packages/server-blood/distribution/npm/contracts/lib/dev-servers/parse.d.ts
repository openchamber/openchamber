export interface DevServerListener {
    port: number;
    pid: number | null;
    command: string;
    directory?: string;
}
export interface DevServerExclusions {
    ownPorts?: number[];
    ownPids?: number[];
}
export declare const isLocallyReachableHost: (host: string) => boolean;
export declare const parseLsofListeners: (output: string | null) => DevServerListener[];
export declare const parseLsofCwds: (output: string | null) => Map<number, string>;
export declare const parseNetstatListeners: (output: string | null) => DevServerListener[];
export declare const selectDevServerCandidates: (listeners: DevServerListener[], { ownPorts, ownPids }?: DevServerExclusions) => DevServerListener[];
export declare const parseProcNetTcpListeners: (output: string | null) => DevServerListener[];
