import { publishSettingsFile } from './settings-publication.js';
import type { SettingsDocument } from './settings-helpers.js';
export declare const updateRawSettingsFile: (filePath: string, update: (settings: SettingsDocument) => boolean | void, publication?: Parameters<typeof publishSettingsFile>[2]) => Promise<void>;
