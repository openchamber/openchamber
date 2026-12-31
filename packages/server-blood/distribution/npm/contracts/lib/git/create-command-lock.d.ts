export declare function markCreateCommand(marker: string | null, link: string): Promise<void>;
export declare function readCreateCommand(markPath: string | null): Promise<{
    link: string;
    markPath: string;
} | null>;
export declare function removeWithCreateCommandLock<T>(marker: string | undefined, remove: () => Promise<T>): Promise<T>;
export declare function removalSafety(pathname: string, discardChanges: boolean): {
    keepUncommittedChanges: boolean;
    registeredOnly: boolean;
};
