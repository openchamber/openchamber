export type Cooldown = {
    until: number;
    retryAt: number | undefined;
};
export declare const activeCooldown: (providerId: string, accessToken: string, now?: number) => Cooldown | null;
export declare const startCooldown: (providerId: string, accessToken: string, response: Response, { fallbackMs, maxMs }: {
    fallbackMs: number;
    maxMs?: number;
}, now?: number) => Cooldown;
export declare const clearCooldowns: (providerId: string) => void;
