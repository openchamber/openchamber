type FrameGrantOptions = {
    now?: () => number;
    randomGrant?: () => string;
};
export declare const createGuestFrameGrants: ({ now, randomGrant }?: FrameGrantOptions) => {
    mint: (guestId: string) => {
        grant: string;
        expiresAt: number;
    };
    mintFrame: (guestId: string, acceptsInline: boolean) => {
        grant: string;
        expiresAt: number;
    } | {
        inline: true;
    };
    use: (grant: string) => string | null;
};
export {};
