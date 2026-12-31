export interface StartupUiPasswordOptions {
    uiPassword?: string | null | undefined;
    uiPasswordFile?: string | undefined;
}
export declare function resolveStartupUiPassword({ uiPassword, uiPasswordFile }: StartupUiPasswordOptions, envPassword: string | undefined): Promise<string | null>;
