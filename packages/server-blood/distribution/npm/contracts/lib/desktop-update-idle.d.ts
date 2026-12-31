export type DesktopUpdateIdle = {
    state: 'idle' | 'busy' | 'unknown';
};
type State = DesktopUpdateIdle['state'];
export type SessionStateReader = {
    getSessionStateSnapshot: () => Readonly<Record<string, {
        status: string;
    }>>;
    getSessionActivitySnapshot: () => Readonly<Record<string, {
        type: string;
    }>>;
    getPendingBlockingRequestsSnapshot: () => Readonly<Record<string, {
        permissions: readonly unknown[];
        forms: readonly unknown[];
        pages: readonly {
            id: string;
        }[];
    }>>;
};
export declare function readSessionActivity(runtime: SessionStateReader): State;
export declare function workingSessionIds(runtime: SessionStateReader): Set<string> | null;
export {};
