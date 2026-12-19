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

export type SkillLocationValue = 'user-opencode' | 'project-opencode' | 'user-claude' | 'project-claude' | 'user-agents' | 'project-agents';

export const SKILL_LOCATION_OPTIONS: Array<{
  value: SkillLocationValue;
  scope: SkillScope;
  source: SkillSource;
  label: string;
  description: string;
}> = [
  {
    value: 'user-opencode',
    scope: 'user',
    source: 'opencode',
    label: 'User / OpenCode',
    description: 'Global OpenCode config location',
  },
  {
    value: 'project-opencode',
    scope: 'project',
    source: 'opencode',
    label: 'Project / OpenCode',
    description: 'Current project .opencode location',
  },
  {
    value: 'user-agents',
    scope: 'user',
    source: 'agents',
    label: 'User / Agents',
    description: 'Global .agents compatibility location',
  },
  {
    value: 'project-agents',
    scope: 'project',
    source: 'agents',
    label: 'Project / Agents',
    description: 'Current project .agents compatibility location',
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

export function locationPartsFrom(value: SkillLocationValue): { scope: SkillScope; source: SkillSource } {
  if (value === 'user-claude') return { scope: 'user', source: 'claude' };
  if (value === 'project-claude') return { scope: 'project', source: 'claude' };
  const match = SKILL_LOCATION_OPTIONS.find((option) => option.value === value);
  if (!match) {
    return { scope: 'user', source: 'opencode' };
  }
  return { scope: match.scope, source: match.source };
}
