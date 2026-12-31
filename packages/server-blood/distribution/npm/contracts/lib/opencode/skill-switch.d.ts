import type { z } from 'zod';
import type { skillSwitchRequestSchema } from './config-v2.js';
export type SkillSwitchInput = z.infer<typeof skillSwitchRequestSchema> & {
    directory: string | null;
};
export declare function setSkillEnabled({ id, enabled, scope, directory }: SkillSwitchInput): {
    changed: string[];
};
