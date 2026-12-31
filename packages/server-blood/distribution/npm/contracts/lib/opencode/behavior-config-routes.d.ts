import type { Application } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { createSkillClientFactory } from './skill-body.js';
export declare const registerBehaviorConfigRoutes: (app: Application, resolveProjectDirectory: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'], clientFor: ReturnType<typeof createSkillClientFactory>) => void;
