import { type ProjectContextDependencies } from './contracts.js';
export declare const mayShareLocalContext: (fs: ProjectContextDependencies['fsPromises'], projectsDir: string, file: string) => Promise<boolean>;
