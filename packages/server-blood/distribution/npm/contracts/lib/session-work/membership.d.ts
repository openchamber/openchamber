import type { SessionMetadata } from '@opencode/client';
export interface WorkSession {
    parentID?: string | null;
    location?: {
        directory: string;
    };
    directory?: string;
    metadata?: SessionMetadata;
    time?: {
        archived?: number;
        idle?: number;
    };
}
export declare const createWorkMembership: ({ chatRoots }?: {
    chatRoots?: string[];
}) => {
    isChatDirectory: (directory: string | null | undefined) => boolean;
    canBeInWork: (session: WorkSession | null | undefined) => boolean;
    canClassify: (session: WorkSession | null | undefined) => boolean;
    isInWork: (session: WorkSession | null | undefined, pinnedInWork: boolean) => boolean;
    isDoneSuggested: (session: WorkSession | null | undefined, pinnedInWork: boolean) => boolean;
};
