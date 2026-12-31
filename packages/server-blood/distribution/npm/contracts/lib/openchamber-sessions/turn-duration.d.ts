import type { TranslatedEvent } from '../event-stream/translate-v2.js';
interface TurnDurationDependencies<Result> {
    persistSessionMetadataPatch: (sessionID: string, patch: {
        openchamber: {
            turn: {
                endedAt: number;
                durationMs: number;
            };
        };
    }, options: {
        directory: string;
    }) => Promise<Result>;
    isChildSession: (sessionID: string) => boolean | undefined;
}
export declare const createTurnDurationRecorder: <Result>({ persistSessionMetadataPatch, isChildSession }: TurnDurationDependencies<Result>) => {
    processPayload: (payload: TranslatedEvent | undefined, directory?: string) => void;
};
export {};
