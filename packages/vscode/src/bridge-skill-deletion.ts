import path from 'node:path';
import { z } from 'zod';
import { retainedSkillSources } from '../../host-shared/lib/opencode/skill-deletion.js';
import { removeInstalledSources } from '../../host-shared/lib/skills-catalog/installed-sources.js';
import { deleteSkill } from './opencodeConfig';
import { buildAppliedResponse } from './config-mutation-response';

const deletion = z.object({
  name: z.string().min(1),
  location: z.object({
    scope: z.enum(['user', 'project']),
    source: z.enum(['opencode', 'agents', 'claude']),
    directory: z.string().min(1).optional(),
    installationId: z.string().min(1).optional(),
  }),
});

export function deleteBridgeSkill(payload: unknown, workingDirectory?: string) {
  const parsed = deletion.safeParse(payload);
  if (!parsed.success || parsed.data.name.trim() !== parsed.data.name) {
    return { success: false, error: 'Invalid skill name or location' };
  }
  const { name, location } = parsed.data;
  if (location.scope === 'project' && (!workingDirectory || !location.directory
    || path.resolve(location.directory) !== path.resolve(workingDirectory))) {
    return { success: false, error: 'Project directory changed. Refresh skills.' };
  }
  const id = deleteSkill(name, workingDirectory, location);
  try {
    removeInstalledSources(name, undefined, retainedSkillSources(location, id, workingDirectory));
  } catch (error) {
    console.error('Failed to forget skill install provenance:', error);
  }
  return { success: true, data: buildAppliedResponse(`Skill ${name} deleted successfully.`) };
}
