import React from 'react';
import type { AttachedFile } from '@/stores/types/sessionTypes';

type Props = {
    files: readonly AttachedFile[];
};

// 只展示已内联为可加载地址的图片；文件引用备注和纯文本附件不进入缩略图行。
const isPreviewableImage = (file: AttachedFile): boolean => (
    file.mimeType.startsWith('image/') && file.dataUrl.length > 0
);

export const ComposerImagePreviews: React.FC<Props> = React.memo(({ files }) => {
    const images = files.filter(isPreviewableImage);
    if (images.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-2 px-3 pt-2" data-testid="composer-image-previews">
            {images.map((file) => (
                <img
                    key={file.id}
                    src={file.dataUrl}
                    alt={file.filename}
                    title={file.filename}
                    draggable={false}
                    decoding="async"
                    className="size-14 rounded-lg border border-edge object-cover"
                />
            ))}
        </div>
    );
});

ComposerImagePreviews.displayName = 'ComposerImagePreviews';
