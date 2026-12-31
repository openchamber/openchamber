import { z } from 'zod';
import { readEnterprisePolicy, withAgentPolicy } from '../enterprise-mode.js';
import { isPermissionMode, PERMISSION_MODES } from '../permission-auto-accept/modes.js';
import { readSpaceSettingFile } from './space-setting-file.js';
import type { permissionDefaultOf as choose } from '../../../contracts/lib/spaces/space-permission-default.js';

const mode = z.enum(PERMISSION_MODES);
const setting = z.strictObject({ mode, permissionModes: z.array(mode).min(1).optional() });

export const permissionDefaultOf: typeof choose = (value, policy = readEnterprisePolicy()) => {
  const { permissionDefaultMode } = withAgentPolicy({ permissionDefaultMode: value }, policy);
  return {
    mode: isPermissionMode(permissionDefaultMode) ? permissionDefaultMode : 'ask',
    ...(policy.permissionModes ? { permissionModes: policy.permissionModes } : {}),
  };
};
export async function readSpacePermissionDefault(file: string) {
  return (await readSpaceSettingFile(file, setting))?.mode ?? null;
}
