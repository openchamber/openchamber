export declare function buildAppliedResponse<Details extends object>(message: string, details?: Details | null): {
    success: boolean;
    message: string;
};
export declare function buildExternalManualRestartResponse(message: string): {
    success: boolean;
    requiresReload: boolean;
    requiresManualRestart: boolean;
    message: string;
};
