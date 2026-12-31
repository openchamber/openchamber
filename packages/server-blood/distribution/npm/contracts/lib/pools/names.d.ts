export declare const shownId: (id: string) => string;
export declare const storedId: (id: string) => string;
export declare const shownEvidenceId: (id: string) => string;
export declare const shown: <Summary extends {
    poolId: string;
}>({ poolId, ...rest }: Summary) => {
    squadId: string;
} & Omit<Summary, "poolId">;
export declare const shownNote: (text: string) => string;
