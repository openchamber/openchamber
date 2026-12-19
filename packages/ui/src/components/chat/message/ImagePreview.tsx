import React from 'react';
import { ImagePreviewCard } from './ImagePreviewCard';
import { ImagePreviewPhone } from './ImagePreviewPhone';
import { useImageAnnotation } from './useImageAnnotation';

type Props = Omit<React.ComponentProps<typeof ImagePreviewCard>, 'editor'> & { phone: boolean };

export function ImagePreview({ phone, onOpenChange, ...props }: Props) {
    const { gallery, popup } = props;
    const close = React.useCallback(() => onOpenChange(false), [onOpenChange]);
    const editor = useImageAnnotation(gallery.current.filename ?? popup.title, close, gallery.index, popup.open, gallery.items);
    const Viewer = phone ? ImagePreviewPhone : ImagePreviewCard;
    return <Viewer {...props} onOpenChange={onOpenChange} editor={editor} />;
}
