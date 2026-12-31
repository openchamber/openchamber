import type { Request } from '../shared/http-contracts.js';
export declare const normalizeCandidateUrl: (value: Request['body']) => string | null;
export declare const candidateUrlType: (url: string) => "lan" | "tunnel";
export declare const isLoopbackCandidateUrl: (url: string) => boolean;
export declare const isLocalOnlyCandidateSet: (candidates: readonly {
    type: string;
}[]) => boolean;
