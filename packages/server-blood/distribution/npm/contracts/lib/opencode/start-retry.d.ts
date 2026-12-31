type StartRetryDependencies = {
    canRestart: (cause?: unknown) => boolean;
    restart: () => void;
};
export declare const createStartRetrySchedule: ({ canRestart, restart }: StartRetryDependencies) => {
    reset: () => void;
    bootstrapFailed: (run: () => void) => boolean;
    bootstrapRetryStarted: () => void;
    restartFailed: (cause: unknown) => void;
};
export {};
