import { skillIdFromPath } from './skillSwitch';
import type { DiscoveredSkill, SkillScope, SkillSource } from './useSkillsStore';

interface RawSkillResponse {
  id?: string;
  name: string;
  path: string;
  scope?: SkillScope;
  source?: SkillSource;
  renamable?: boolean;
  sources?: {
    md?: {
      description?: string;
    };
  };
}

export function parseSkillGroup(path: string): string | undefined {
  const normalizedPath = path.replace(/\\/g, '/');
  const idx = normalizedPath.lastIndexOf('/skills/');
  if (idx === -1) return undefined;
  const relative = normalizedPath.substring(idx + '/skills/'.length);
  const parts = relative.split('/');
  return parts.length >= 3 ? parts[0] : undefined;
}

export const readListedSkills = (rawSkills: RawSkillResponse[]): DiscoveredSkill[] => rawSkills.map((s) => ({
  id: s.id ?? skillIdFromPath(s.path, s.name),
  name: s.name,
  path: s.path,
  scope: s.scope ?? 'user',
  source: s.source ?? 'opencode',
  description: s.sources?.md?.description || '',
  group: parseSkillGroup(s.path),
  renamable: s.renamable === true,
}));
