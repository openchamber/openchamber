import type { SettingsDocument } from './settings-helpers.js';
export type TypographySettings = {
    fontSize?: number;
    chatFontSize?: number;
    chatLineHeight?: number;
    terminalFontSize?: number;
    editorFontSize?: number;
};
export declare const sanitizeTypographySettings: (candidate: SettingsDocument) => TypographySettings;
