export declare const RELAY_HEADSTART_MS = 1500;
export interface RouteFailure<Route> {
    route: Route;
    index: number;
    error: Error;
}
export interface RouteWinner<Route, Result> {
    route: Route;
    index: number;
    result: Result;
}
export interface RouteChoice<Route, Result> {
    winner: RouteWinner<Route, Result> | null;
    failures: RouteFailure<Route>[];
}
export declare const waitHeadstart: (ms?: number) => Promise<void>;
export declare function chooseRoute<Route extends {
    kind: string;
}, Result>({ routes, probe, includeRelay, headstart, preference }: {
    routes: readonly Route[];
    probe: (route: Route, index: number) => Promise<Result>;
    includeRelay: boolean;
    headstart?: (() => Promise<void>) | undefined;
    preference?: () => Promise<void>;
}): Promise<RouteChoice<Route, Result>>;
