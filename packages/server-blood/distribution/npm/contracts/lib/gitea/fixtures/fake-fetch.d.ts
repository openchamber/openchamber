import fixtures from './api.json' with { type: 'json' };
export declare const ORIGIN = "https://gitea.example.com";
export { fixtures };
export type FixtureJson = null | boolean | number | string | FixtureJson[] | {
    [key: string]: FixtureJson | undefined;
};
export interface FixtureCall {
    method: string;
    url: URL;
    headers: HeadersInit;
    redirect: RequestRedirect | undefined;
    body: FixtureJson | undefined;
}
export type FixtureBody = FixtureJson | Response | undefined;
export type FixtureRoute = FixtureBody | ((request: FixtureCall) => FixtureBody | Promise<FixtureBody>);
export interface FixtureRoutes {
    [key: string]: FixtureRoute;
}
export type FixtureRequestInit = Omit<RequestInit, 'body'> & {
    body?: string | undefined;
};
export declare function fakeGitea(routes?: FixtureRoutes): {
    fetch: (input: string | URL, init?: FixtureRequestInit) => Promise<Response>;
    calls: FixtureCall[];
};
export declare const HEAD: string;
export declare const MERGE_BASE: string;
export declare function forkNetworkRoutes(extra?: FixtureRoutes): FixtureRoutes;
export declare const resolveForkRemote: () => Promise<{
    repos: {
        owner: string;
        name: string;
        repoPath: string;
        url: string;
        remoteName: string;
    }[];
}>;
export declare const replay: ({ status, body }: {
    status: number;
    body: string;
}) => Response;
