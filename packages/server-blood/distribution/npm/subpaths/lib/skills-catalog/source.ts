import { binding } from '../../native.js';
import type { parseSkillRepoSource as Parse } from '../../../contracts/lib/skills-catalog/source.js';

export const parseSkillRepoSource = binding<typeof Parse>('other.skillSource');
