import React from 'react';

import { useMobileAppActions } from '@/apps/mobileAppContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import type { AttachmentOpenTarget } from '@/lib/messages/attachmentPreview';
import { getDirectoryForFilePath } from '@/lib/path-utils';
import { useOpenTrackerItem, type TrackerItemEvent } from '@/components/sourceBoard/openTrackerItem';
import { useUIStore } from '@/stores/useUIStore';
import type { ShowToolPopup } from './types';

export function useOpenAttachment(onShowPopup: ShowToolPopup | undefined) {
    const runtime = React.useContext(RuntimeAPIContext);
    const mobileActions = useMobileAppActions();
    const effectiveDirectory = useEffectiveDirectory();
    const openTrackerItem = useOpenTrackerItem();

    return React.useCallback((target: AttachmentOpenTarget, event?: TrackerItemEvent, trigger?: HTMLElement) => {
        if (target.kind === 'external') {
            openTrackerItem(target.url, effectiveDirectory, event);
            return;
        }
        if (target.kind === 'popup') {
            onShowPopup?.(target.popup, trigger);
            return;
        }
        if (runtime?.editor) {
            void runtime.editor.openFile(target.path);
            return;
        }
        const directory = effectiveDirectory || getDirectoryForFilePath(effectiveDirectory, target.path);
        useUIStore.getState().openContextFile(directory, target.path);
        mobileActions?.openFiles();
    }, [effectiveDirectory, mobileActions, onShowPopup, openTrackerItem, runtime]);
}
