export type MayStart = () => Promise<boolean>;
export declare const assertMayStart: (mayStart: MayStart | undefined) => Promise<void>;
