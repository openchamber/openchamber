export interface PairingRelay {
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: {
        kty: 'EC';
        crv: 'P-256';
        x: string;
        y: string;
    };
}
export interface PairingLink {
    pairingId: string;
    secret: string;
    label: string | null;
    serverId?: string;
    directUrls: string[];
    relayServerIds: string[];
    relays: PairingRelay[];
}
export declare const decompressP256PublicJwk: (encoded: string) => PairingRelay['hostEncPubJwk'] | null;
export declare const parsePairingLink: (value: string) => PairingLink | null;
