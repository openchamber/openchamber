export declare class QuotaRouteError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string);
}
