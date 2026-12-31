import type { EnterprisePolicyOptions } from '../enterprise-mode.js';
export interface CuratedSkillsSource {
    id: string;
    label: string;
    description: string;
    source: string;
    defaultSubpath?: string;
    sourceType: 'github';
    excludedSkills?: string[];
}
export declare function getCuratedSkillsSources(policyOptions?: EnterprisePolicyOptions): CuratedSkillsSource[];
