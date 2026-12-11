import React from 'react';

import {
    setDraftProjectPickerOpen,
    subscribeDraftProjectPickerRequests,
} from '@/components/chat/composer/state/draftProjectPickerRequest';

export function useDraftProjectPickerOwner(owner: boolean, pickerOpen: boolean, openPicker: () => void): void {
    const openPickerRef = React.useRef(openPicker);
    React.useLayoutEffect(() => {
        openPickerRef.current = openPicker;
    });

    React.useEffect(() => {
        if (!owner) return;
        return subscribeDraftProjectPickerRequests(() => openPickerRef.current());
    }, [owner]);

    React.useEffect(() => {
        if (!owner) return;
        setDraftProjectPickerOpen(pickerOpen);
        return () => setDraftProjectPickerOpen(false);
    }, [owner, pickerOpen]);
}
