export type TerminalThemeMode = 'light' | 'dark';
export interface TerminalThemeAppearance {
    themeMode: TerminalThemeMode;
    foreground?: unknown;
    background?: unknown;
    modeEnabled?: boolean | undefined;
}
export interface TerminalThemeResponses {
    pending: string;
    responses: string[];
    modeEnabled: boolean;
}
export declare const terminalThemeModeReport: (themeMode: TerminalThemeMode) => string;
export declare const consumeTerminalThemeQueries: (pending: string, data: string, appearance: TerminalThemeAppearance, { respondToPrimaryDeviceAttributes }?: {
    respondToPrimaryDeviceAttributes?: boolean | undefined;
}) => TerminalThemeResponses;
