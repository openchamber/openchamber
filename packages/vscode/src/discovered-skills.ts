import type { SkillScope, SkillSource } from './opencodeConfig';

export type DiscoveredSkill = {
  modelSkillId?: string;
  id?: string;
  name: string;
  path: string;
  scope: SkillScope;
  source: SkillSource;
  description?: string;
  content?: string;
};

export const BUILT_IN_SKILL_LOCATION = '<built-in>';

export const mergeDiscoveredSkills = (
  primarySkills: DiscoveredSkill[] = [],
  fallbackSkills: DiscoveredSkill[] = []
): DiscoveredSkill[] => {
  const merged: DiscoveredSkill[] = [];
  const seenNames = new Set<string>();

  const appendSkill = (skill: DiscoveredSkill | null | undefined) => {
    if (!skill) {
      return;
    }
    const name = typeof skill?.name === 'string' ? skill.name.trim() : '';
    if (!name || seenNames.has(name)) {
      return;
    }
    seenNames.add(name);
    merged.push(skill);
  };

  for (const skill of primarySkills || []) appendSkill(skill);
  for (const skill of fallbackSkills || []) appendSkill(skill);

  return merged;
};
