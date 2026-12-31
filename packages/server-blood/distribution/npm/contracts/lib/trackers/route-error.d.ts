export declare class TrackerRouteError<Code = unknown> extends Error {
    status: number;
    code: Code;
    constructor(status: number, code: Code, message: string | undefined);
}
export declare const routeError: <Code>(status: number, code: Code, message: string | undefined) => TrackerRouteError<Code>;
