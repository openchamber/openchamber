export interface SlotReservation {
    bind(sessionId: string): void;
    release(): void;
}
export declare function createSlotReservations({ now, holdMs }?: {
    now?: () => number;
    holdMs?: number;
}): {
    reserve: (readFree: () => Promise<{
        total: number;
        free: number;
    }>) => Promise<SlotReservation>;
    outstanding: (busySessionIds: ReadonlySet<string>) => number;
};
export type SlotReservations = ReturnType<typeof createSlotReservations>;
