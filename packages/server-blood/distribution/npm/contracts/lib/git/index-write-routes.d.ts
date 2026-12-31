import type { Application } from '../shared/http-contracts.js';
type IndexWrites = Pick<typeof import('./index.js'), 'revertFile' | 'commit'>;
export declare const registerGitIndexWriteRoutes: (app: Application, getGitLibraries: () => Promise<IndexWrites>) => (directory: string) => Promise<PromiseSettledResult<unknown>[]>;
export {};
