import { z } from 'zod';
import { AGENT_SCOPE, getJsonWriteTarget, readConfigLayers, writeConfig } from './opencodeConfig';
import { writeExperimentalFlag, type ExperimentalConfigFlag } from './opencode-config-v2';
import { createSkillClientFactory } from '../../host-shared/lib/opencode/skill-body.js';
import { applyExperimentalFlag } from '../../host-shared/lib/opencode/experimental-flag-apply.js';
import type { BridgeContext, BridgeRequest, BridgeResponse } from './bridge';

const FLAG_BY_TYPE = new Map<string, ExperimentalConfigFlag>([
  ['api:config/skill-mcp', 'mcp_skills'],
  ['api:config/mcp-apps', 'mcp_apps'],
]);

export const handleExperimentalFlagBridgeMessage = async ({ id, type, payload }: BridgeRequest, ctx: BridgeContext | undefined): Promise<BridgeResponse | null> => {
  const flag = FLAG_BY_TYPE.get(type);
  if (!flag) return null;
  const parsed = z.object({ enabled: z.boolean() }).safeParse(payload);
  if (!parsed.success) return { id, type, success: false, error: 'enabled must be a boolean' };
  const { enabled } = parsed.data;
  const target = getJsonWriteTarget(readConfigLayers(), AGENT_SCOPE.USER);
  const changed = writeExperimentalFlag(target.config, flag, enabled);
  const apiUrl = ctx?.manager?.getApiUrl();
  if (changed) writeConfig(target.config, target.path);
  if (changed && apiUrl) {
    const clientFor = createSkillClientFactory(() => ctx?.manager?.getOpenCodeAuthHeaders(apiUrl) || {}, (route) => `${apiUrl.replace(/\/+$/, '')}${route}`);
    await applyExperimentalFlag(clientFor, target.path, flag, enabled).catch(() => undefined);
  }
  return { id, type, success: true, data: { success: true, changed } };
};
