
import { z } from 'zod';

import { PERMISSION_MODES, isPermissionMode } from '../permission-auto-accept/modes.js';
import { readEnterprisePolicy, withAgentPolicy } from '../enterprise-mode.js';
import { readSpaceSettingFile } from './space-setting-file.js';
import type { SettingsDocument } from '../settings/settings-helpers.js';
import type { EnterprisePolicy } from '../enterprise-mode.js';
import type { PermissionMode } from '../permission-auto-accept/modes.js';

const permissionDefaultSchema = z.object({ mode: z.enum(PERMISSION_MODES), permissionModes: z.array(z.enum(PERMISSION_MODES)).min(1).optional() }).strict();

export interface SpacePermissionDefault {
  mode: PermissionMode;
  permissionModes?: PermissionMode[];
}

export const permissionDefaultOf = (value: SettingsDocument[string], policy: EnterprisePolicy = readEnterprisePolicy()): SpacePermissionDefault => {
  const mode = withAgentPolicy({ permissionDefaultMode: value }, policy).permissionDefaultMode;
  const setting: SpacePermissionDefault = { mode: isPermissionMode(mode) ? mode : 'ask' };
  if (policy.permissionModes) setting.permissionModes = policy.permissionModes;
  return setting;
};

export const readSpacePermissionDefault = async (filePath: string) => (await readSpaceSettingFile(filePath, permissionDefaultSchema))?.mode ?? null;
