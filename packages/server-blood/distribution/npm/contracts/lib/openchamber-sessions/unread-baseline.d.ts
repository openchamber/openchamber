import type { FileStoreOptions } from './contracts.js';
export interface UnreadBaselineOverlay {
    time: {
        viewed: number;
    };
}
export declare function withUnreadBaseline<Session>(session: Session, since: number): Session | UnreadBaselineOverlay;
export declare const createUnreadBaseline: ({ dataDir, fsPromises, now, }: FileStoreOptions) => {
    get: () => Promise<number | null>;
};
