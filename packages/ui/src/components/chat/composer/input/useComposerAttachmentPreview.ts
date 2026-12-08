import React from 'react';
import type { ToolPopupContent } from '../../message/types';



export function useComposerAttachmentPreview() {
    const [attachmentPreview, setAttachmentPreview] = React.useState<ToolPopupContent>({
        open: false,
        title: '',
        content: '',
    });

    const [attachmentPreviewMounted, setAttachmentPreviewMounted] = React.useState(false);

    React.useEffect(() => {
        if (attachmentPreview.open) {
            setAttachmentPreviewMounted(true);
        }
    }, [attachmentPreview.open]);
    const handleShowAttachmentPreview = setAttachmentPreview;

    const handleAttachmentPreviewOpenChange = React.useCallback((open: boolean) => {
        setAttachmentPreview((prev) => ({ ...prev, open }));
    }, []);

    return {
    attachmentPreview, attachmentPreviewMounted, handleShowAttachmentPreview,
    handleAttachmentPreviewOpenChange,
    };
}
