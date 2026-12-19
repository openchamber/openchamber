import { z } from 'zod';
import { opencodeClient } from './client';

export const supportsMcpSkillsFlag = async (directory: string | null) => {
  const { version } = await opencodeClient.getScopedSdkClient(directory).server.info();
  const release = /^v?2\.(\d+)\.(\d+)/.exec(version);
  return release !== null && (release[1] === '5' || (release[1] === '4' && Number(release[2]) >= 2));
};

const experimentalFlags = z.object({ mcp_skills: z.boolean().optional(), mcp_apps: z.boolean().optional() });

export const readMcpFlag = async (directory: string | null, flag: 'mcp_skills' | 'mcp_apps') => {
  const config = await opencodeClient.getConfig(directory);
  return experimentalFlags.parse(config.experimental ?? {})[flag] === true;
};
