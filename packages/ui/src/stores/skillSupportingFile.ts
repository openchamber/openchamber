import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const supportingFileResponseSchema = z.object({ content: z.string() });

export const skillDirectoryQuery = (directory: string | null) => directory ? `?directory=${encodeURIComponent(directory)}` : '?machineOnly=1';

export async function readSkillFile(skillName: string, filePath: string, directory: string | null) {
  const response = await runtimeFetch(`/api/config/skills/${encodeURIComponent(skillName)}/files/${encodeURIComponent(filePath)}${skillDirectoryQuery(directory)}`);
  if (!response.ok) throw new Error(`Reading the skill file failed with status ${response.status}`);
  const parsed = supportingFileResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('The skill file response has no content');
  return parsed.data.content;
}
