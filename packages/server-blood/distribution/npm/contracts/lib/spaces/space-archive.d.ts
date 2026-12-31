import { archivedChatOf } from './space-opencode.js';
import type { ExportedChat } from './space-opencode.js';
import type { RequestHandler } from '../shared/http-contracts.js';
export declare const ARCHIVE_MAX_CHATS = 1000;
export interface ListedArchiveChat {
    id: unknown;
    title: unknown;
}
export interface ArchiveChatSource {
    listChats: () => Promise<{
        chats: ListedArchiveChat[];
        complete: boolean;
    }>;
    exportChat: (id: string) => Promise<ExportedChat>;
}
export interface SaveArchiveChats {
    spaceId: string;
    name: unknown;
    projectDirectory: string | null;
    source: ArchiveChatSource;
    allowUnsaved: boolean;
}
export interface SpaceArchiveOptions<Imported, Removed> {
    dataDir: string;
    hostOpenCode: {
        importChat: (chat: ReturnType<typeof archivedChatOf>) => Promise<Imported>;
        removeChat: (id: string) => Promise<Removed>;
    };
    logger?: Pick<Console, 'warn'>;
    now?: () => number;
}
export declare function createSpaceArchive<Imported, Removed>({ dataDir, hostOpenCode, logger, now }: SpaceArchiveOptions<Imported, Removed>): {
    guard: RequestHandler;
    listArchives: () => {
        spaceId: string;
        name: unknown;
        projectDirectory: string | null;
        directory: string;
        archivedAt: number;
    }[];
    isArchivedChat: (id: string) => boolean;
    saveChats: ({ spaceId, name, projectDirectory, source, allowUnsaved }: SaveArchiveChats) => Promise<{
        saved: number;
        tooLarge: string[];
        failed: number;
        listed: boolean;
    }>;
    directoryOf: (spaceId: string) => string;
};
