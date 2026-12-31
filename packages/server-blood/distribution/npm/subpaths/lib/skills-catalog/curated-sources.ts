import { binding } from '../../native.js';
import { readEnterprisePolicy } from '../enterprise-mode.js';
import type { CuratedSkillsSource } from '../../../contracts/lib/skills-catalog/curated-sources.js';
export type { CuratedSkillsSource } from '../../../contracts/lib/skills-catalog/curated-sources.js';

const sources: CuratedSkillsSource[] = JSON.parse(binding<(input: string) => string>('other.curatedSources')(''));

export function getCuratedSkillsSources(options?: Parameters<typeof readEnterprisePolicy>[0]) {
  return readEnterprisePolicy(options).hideBuiltinSkillCatalogs ? [] : sources.slice();
}
