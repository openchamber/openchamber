import { type GuestSettingField, type GuestSettingsSection } from '@openchamber/sdk';
import type { GuestAuthEntry } from './auth-store.js';
import type { GuestRecord } from './contracts.js';
export declare const acceptsSetting: (field: GuestSettingField, value: string) => boolean;
export declare const extensionSettingsOf: (entry: GuestAuthEntry | null | undefined, sections?: GuestSettingsSection[]) => {
    settings: Record<string, string>;
    secrets: Record<string, string>;
};
export declare const serviceSettingsOf: (entry: GuestAuthEntry | null | undefined, guest: Pick<GuestRecord, 'integration' | 'settings'>) => {
    [x: string]: string;
};
