export const INTERNAL_SKILL_NAMES = ['dd-bridge'] as const;

const INTERNAL_SKILLS = new Set<string>(INTERNAL_SKILL_NAMES);

export const isInternalSkill = (name: string | null | undefined): boolean => (
  name ? INTERNAL_SKILLS.has(name.trim()) : false
);
