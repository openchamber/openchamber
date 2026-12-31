import { mintOutsideFileGrant } from '../fs/outside-file-grants.js';
import type { DirectoryValidation } from '../projects/contracts.js';
import type { Application } from '../shared/http-contracts.js';
import type { LocalImageInspectionOptions } from './inspect-image.js';
type OutsideFileGrantOptions = NonNullable<Parameters<typeof mintOutsideFileGrant>[1]>;
export interface MarkdownImageGrantDependencies {
    fsPromises: LocalImageInspectionOptions['fsPromises'] & NonNullable<OutsideFileGrantOptions['fsPromises']>;
    path: typeof import('node:path');
    crypto: NonNullable<OutsideFileGrantOptions['crypto']>;
    validateDirectoryPath: (directory: string) => Promise<DirectoryValidation>;
    buildOpenCodeUrl: (route: string, prefix: string) => string;
    getOpenCodeAuthHeaders: () => Record<string, string>;
}
export declare const registerMarkdownImageGrantRoutes: (app: Application, dependencies: MarkdownImageGrantDependencies) => void;
export {};
