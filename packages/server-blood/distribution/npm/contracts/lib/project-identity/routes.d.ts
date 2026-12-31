import type { Application } from '../shared/http-contracts.js';
import type { ProjectIdentityRuntime } from './runtime.js';
export declare const registerProjectIdentityRoutes: (app: Application, { projectIdentityRuntime }: {
    projectIdentityRuntime: Pick<ProjectIdentityRuntime, 'identityOf' | 'projectIdsWithIdentity'>;
}) => void;
