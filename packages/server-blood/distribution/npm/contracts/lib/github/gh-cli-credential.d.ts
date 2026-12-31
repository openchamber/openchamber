interface TokenAnswer {
    token: string | null;
    answered: boolean;
    missing: boolean;
}
declare function ghStateStamp(): Promise<string>;
export declare const ghConfigStamp: typeof ghStateStamp;
export declare function readGhCliToken(host?: string | null, login?: string | null): Promise<TokenAnswer>;
export declare function getGhCliToken(host?: string | null, login?: string | null): Promise<string | null>;
export declare function forgetGhCliToken<Token>(host: string | null | undefined, token: Token): void;
export {};
