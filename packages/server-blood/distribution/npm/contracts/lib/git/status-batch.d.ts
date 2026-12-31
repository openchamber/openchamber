import type { Application } from '../shared/http-contracts.js';
import type { getStatus } from './service.js';
export type NonRepositoryStatus = {
    current: '';
    tracking: null;
    ahead: 0;
    behind: 0;
    files: [];
    isClean: true;
};
export type StatusBatchDirectoryResult = {
    isGitRepository: true;
    status: Awaited<ReturnType<typeof getStatus>>;
} | {
    isGitRepository: false;
    status: NonRepositoryStatus;
};
export type StatusBatchApp = Pick<Application, 'post'>;
export declare function registerGitStatusBatchRoute(app: StatusBatchApp, readDirectory: (directory: string, mode: 'light' | undefined) => Promise<StatusBatchDirectoryResult>): void;
