import type { SettingsDocument } from './settings/settings-helpers.js';
export declare const applyOutboundProxySetting: (value: SettingsDocument[string]) => void;
export declare const applyOutboundProxyAtStartup: (readSettings: () => Promise<SettingsDocument>) => Promise<void>;
