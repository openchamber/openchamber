import React from 'react';
import { useChatSearchDirectory } from '@/hooks/useChatSearchDirectory';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSyncStore } from '@/sync/global-sync-store';
import { toProjectRelativeMentionPath } from '../../composer/attachments/filePaths';



export function useComposerMentionPaths() {
    const chatSearchDirectory = useChatSearchDirectory();
    const syncedHome = useGlobalSyncStore((state) => state.path.home);
    const storeHome = useDirectoryStore((state) => state.homeDirectory);
    const homeDirectory = syncedHome || storeHome;
    const toMentionPath = React.useCallback(
        (absolutePath: string) => toProjectRelativeMentionPath(absolutePath, chatSearchDirectory || ""),
        [chatSearchDirectory],
    );

    return {
        chatSearchDirectory, homeDirectory, toMentionPath,
    };
}
