export interface TitleModelSettings {
    titleModelOverride?: unknown;
    titleModelVariant?: unknown;
}
export declare const titleModelOf: (settings: TitleModelSettings | null | undefined) => import("../opencode/config-v2-contracts.js").ModelSelection | null;
export declare const readTitleModel: () => import("../opencode/config-v2-contracts.js").ModelSelection | null;
