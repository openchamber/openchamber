import type { ProviderDescriptor } from './provider-contract.js';
export declare const joinProjectPath: (owner: string, name: string) => string;
export declare const splitProjectPath: (path: string) => {
    owner: string;
    name: string;
};
export declare const allowsTopLevelProjects: (descriptor: Pick<ProviderDescriptor, 'repositoryPath'> | null | undefined) => boolean;
