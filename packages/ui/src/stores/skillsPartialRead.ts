import type { DiscoveredSkill } from './useSkillsStore';

export const mergePartialSkills = (
  partial: DiscoveredSkill[],
  previous: DiscoveredSkill[],
): DiscoveredSkill[] => {
  const partialNames = new Set(partial.map((skill) => skill.name));
  const carried = previous.filter((skill) => !partialNames.has(skill.name) && skill.renamable !== true);
  return carried.length > 0 ? [...partial, ...carried] : partial;
};
