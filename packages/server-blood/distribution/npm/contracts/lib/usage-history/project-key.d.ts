export declare const GLOBAL_PROJECT_KEY = "global";
export declare const CHATS_PROJECT_KEY = "chats";
export interface UsageProjectSource {
    id: string;
    canonical: string;
}
export declare const usageProjectKey: (project: UsageProjectSource, chatRoots: readonly string[], storageIdOf?: (projectId: string) => string) => string;
