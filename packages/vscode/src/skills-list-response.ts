import { mergeDiscoveredSkills, type DiscoveredSkill } from './discovered-skills';
import { discoverSkills, isManagedSkillPath } from './opencodeConfig';
import { buildSkillListResponse } from '../../host-shared/lib/opencode/external-skill-switches.js';

export const buildSkillsListResponse = (
  openCodeSkills: DiscoveredSkill[] | null,
  workingDirectory: string | undefined,
  launchEnvironment: NodeJS.ProcessEnv | null,
) => ({
  ...buildSkillListResponse(
    mergeDiscoveredSkills(openCodeSkills || [], discoverSkills(workingDirectory)).map((skill) => ({
      ...skill,
      renamable: Boolean(skill.path && skill.path !== '<built-in>' && isManagedSkillPath(skill.path, workingDirectory)),
    })),
    launchEnvironment,
    openCodeSkills === null,
  ),
  modelSkillIds: openCodeSkills?.flatMap((skill) => skill.modelSkillId ? [skill.modelSkillId] : []),
});
