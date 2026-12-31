type Checkout = {
    id: string;
    packageRoot: string;
};
export declare const discardDetached: (directories: string[]) => Promise<void>;
export declare const hasPendingSwap: (persistPath: string, id: string, root: string) => Promise<boolean>;
export declare const isRestoredGuestCheckout: (persistPath: string, id: string, root: string) => Promise<boolean>;
export declare const repairPendingGuestPins: (persistPath: string, gitBinary?: string) => Promise<string[]>;
export declare const isGuestSwapArtifactPath: (persistPath: string, root: string) => Promise<boolean>;
export declare const detachedCheckouts: (persistPath: string) => Promise<string[]>;
export declare const recoverGuestCheckouts: (persistPath: string, repairPins?: boolean) => Promise<string[]>;
export declare const recoverIdleGuestCheckouts: (persistPath: string, repairPins?: boolean) => Promise<string[]>;
export declare const swapGuestCheckout: (guest: Checkout, copies: string, staged: string) => Promise<boolean>;
export {};
