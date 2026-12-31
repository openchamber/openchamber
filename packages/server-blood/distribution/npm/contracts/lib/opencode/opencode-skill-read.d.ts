import type { Request } from '../shared/http-contracts.js';
import type { createSkillClientFactory } from './skill-body.js';
import { type ListedSkill } from './skills.js';
interface OpenCodeSkillReaderOptions {
    getOpenCodePort: () => number | null | undefined;
    openCodeClient: ReturnType<typeof createSkillClientFactory>;
}
export declare const createOpenCodeSkillReader: ({ getOpenCodePort, openCodeClient }: OpenCodeSkillReaderOptions) => (workingDirectory: string | null, req: Pick<Request, 'query'>) => Promise<ListedSkill[] | null>;
export {};
