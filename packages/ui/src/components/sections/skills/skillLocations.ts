import type { I18nKey } from '@/lib/i18n';
import type { DiscoveredSkill, SkillScope, SkillSource } from '@/stores/useSkillsStore';

export function skillDeletionTarget(skill: DiscoveredSkill, directory: string | null) {
  const { name, scope, source } = skill;
  const file = skill.path.replace(/\\/g, '/');
  if (!name || /[\\/:]/.test(name) || name === '.' || name === '..' || !file.endsWith(`/${name}/SKILL.md`)) return null;
  const root = file.slice(0, -`/${name}/SKILL.md`.length);
  const folder = source === 'opencode' && root.endsWith('/skill') ? 'skill' : 'skills';
  if (scope === 'project') {
    const project = directory?.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!directory || root !== `${project}/.${source}/${folder}`) return null;
  } else if (!root.endsWith(source === 'opencode' ? `/${folder}` : `/.${source}/skills`)) {
    return null;
  }
  const location = source === 'opencode' ? { scope, source, installationId: `root:${root}` } : { scope, source };
  return { name, directory, location };
}

type SkillLocationValue = 'user-opencode' | 'project-opencode' | 'user-claude' | 'project-claude' | 'user-agents' | 'project-agents';

export const SKILL_LOCATION_TEXT: Record<SkillLocationValue, { label: I18nKey; description: I18nKey }> = {
  'user-opencode': {
    label: 'settings.skills.location.option.userOpencode.label',
    description: 'settings.skills.location.option.userOpencode.description',
  },
  'project-opencode': {
    label: 'settings.skills.location.option.projectOpencode.label',
    description: 'settings.skills.location.option.projectOpencode.description',
  },
  'user-claude': {
    label: 'settings.skills.location.option.userClaude.label',
    description: 'settings.skills.location.option.userClaude.description',
  },
  'project-claude': {
    label: 'settings.skills.location.option.projectClaude.label',
    description: 'settings.skills.location.option.projectClaude.description',
  },
  'user-agents': {
    label: 'settings.skills.location.option.userAgents.label',
    description: 'settings.skills.location.option.userAgents.description',
  },
  'project-agents': {
    label: 'settings.skills.location.option.projectAgents.label',
    description: 'settings.skills.location.option.projectAgents.description',
  },
};

export const SKILL_LOCATION_OPTIONS: Array<{
  value: SkillLocationValue;
  scope: SkillScope;
  source: SkillSource;
}> = [
  {
    value: 'user-opencode',
    scope: 'user',
    source: 'opencode',
  },
  {
    value: 'project-opencode',
    scope: 'project',
    source: 'opencode',
  },
  {
    value: 'user-agents',
    scope: 'user',
    source: 'agents',
  },
  {
    value: 'project-agents',
    scope: 'project',
    source: 'agents',
  },
];

export function locationValueFrom(scope: SkillScope, source: SkillSource): SkillLocationValue {
  if (scope === 'project' && source === 'claude') return 'project-claude';
  if (scope === 'project' && source === 'agents') return 'project-agents';
  if (source === 'claude') return 'user-claude';
  if (scope === 'project') return 'project-opencode';
  if (source === 'agents') return 'user-agents';
  return 'user-opencode';
}

export function mcpSkillServer(skill: { name: string; path?: string } | null | undefined): string | null {
  const separator = skill?.name.indexOf(':') ?? -1;
  return skill?.path === '<built-in>' && separator > 0 ? skill.name.slice(0, separator) : null;
}
