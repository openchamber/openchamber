export declare const UNREADABLE_LIMIT_MINUTES = 30;
export declare const UNREADABLE_EVENT_TEXT = "OpenChamber could not read it for 30 minutes";
export declare const UNREADABLE_NEXT = "You are no longer watching it, and nothing about it is known since. Check it yourself; call wait.start with source \"pr\" again when you need to wait for it once more.";
export declare function createReadClock<Watch extends {
    startedAt: number;
}>(now: () => number): {
    markRead: (watch: Watch) => void;
    isUnreadable: (watch: Watch) => boolean;
    start: (check: () => Promise<void>) => void;
    stop: () => void;
};
