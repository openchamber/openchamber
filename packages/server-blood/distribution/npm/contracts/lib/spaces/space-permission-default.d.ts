import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { EnterprisePolicy } from '../enterprise-mode.js';
import type { PermissionMode } from '../permission-auto-accept/modes.js';
export interface SpacePermissionDefault {
    mode: PermissionMode;
    permissionModes?: PermissionMode[];
}
export declare const permissionDefaultOf: (value: SettingsDocument[string], policy?: EnterprisePolicy) => SpacePermissionDefault;
export declare const readSpacePermissionDefault: (filePath: string) => Promise<"ask" | "auto" | "safety" | null>;
