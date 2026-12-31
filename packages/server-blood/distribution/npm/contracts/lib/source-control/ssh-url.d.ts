export declare function parseSshUrl(value: string | null | undefined): {
    host: string;
    port: number;
} | null;
export declare function normalizeSshUrl(value: string | null | undefined, { label }?: {
    label?: string | undefined;
}): string | null;
export declare function sshHostMatches(sshUrl: string | null | undefined, host: string, port: number): boolean;
export declare function ownedSshInstance({ host, port, sshPort, knownSshHosts }: {
    host: string;
    port?: number;
    sshPort?: number;
    knownSshHosts?: Array<{
        instance: string;
        sshUrl: string;
    }>;
}): string | null;
