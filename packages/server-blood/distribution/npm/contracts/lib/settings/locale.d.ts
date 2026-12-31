export interface PersistedLocaleSettings {
    locale?: unknown;
}
export declare const readPersistedLocale: (runtime: {
    readSettingsFromDisk: () => Promise<PersistedLocaleSettings>;
}) => Promise<string | undefined>;
