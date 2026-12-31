import type { Application } from '../shared/http-contracts.js';
import type { createSessionKnowledgeRuntime } from './runtime.js';
export interface SessionKnowledgeRouteDependencies {
    sessionKnowledgeRuntime: Pick<ReturnType<typeof createSessionKnowledgeRuntime>, 'sync' | 'collectSummaryForSession' | 'collectSummary' | 'setPin'>;
}
export declare const registerSessionKnowledgeRoutes: (app: Application, dependencies: SessionKnowledgeRouteDependencies) => void;
