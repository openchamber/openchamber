import React from 'react';

import type { ToolPopupContent } from '@/components/chat/message/types';

type MarkdownRendererToolPopup = {
    popup: ToolPopupContent | null;
    onShowPopup: ((content: ToolPopupContent) => void) | undefined;
    onPopupOpenChange: (open: boolean) => void;
    discardPopup: () => void;
};

export const useMarkdownRendererToolPopup = (enabled: boolean): MarkdownRendererToolPopup => {
    const [popup, setPopup] = React.useState<ToolPopupContent | null>(null);

    const handleShowPopup = setPopup;

    const handlePopupOpenChange = React.useCallback((open: boolean) => {
        setPopup((prev) => (prev ? { ...prev, open } : prev));
    }, []);

    const discardPopup = React.useCallback(() => setPopup(null), []);

    return {
        popup: enabled ? popup : null,
        onShowPopup: enabled ? handleShowPopup : undefined,
        onPopupOpenChange: handlePopupOpenChange,
        discardPopup,
    };
};
