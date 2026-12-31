export interface StartupPerformanceDetails {
    durationMs?: number;
    totalDurationMs?: number;
    attempt?: number;
    outcome?: string;
    routeClass?: string;
}
export declare const recordStartupPerformance: (phase: string, details?: StartupPerformanceDetails) => void;
