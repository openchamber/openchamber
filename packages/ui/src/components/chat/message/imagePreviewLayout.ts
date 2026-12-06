const IMAGE_PREVIEW_HEADER_MIN_WIDTH = 240;

type Size = { width: number; height: number };

type ImagePreviewLayout = {
    width: number;
    height: number;
    columnWidth: number;
};

export const getImagePreviewLayout = (
    naturalSize: Size | null,
    viewport: Size,
    isMobile: boolean,
): ImagePreviewLayout => {
    const maxWidth = Math.max(160, viewport.width * (isMobile ? 0.86 : 0.75));
    const maxHeight = Math.max(160, viewport.height * (isMobile ? 0.72 : 0.75));

    if (!naturalSize) {
        return {
            width: Math.round(maxWidth),
            height: Math.round(maxHeight),
            columnWidth: Math.round(maxWidth),
        };
    }

    const scale = Math.min(1, maxWidth / naturalSize.width, maxHeight / naturalSize.height);
    const width = Math.max(1, Math.round(naturalSize.width * scale));
    const height = Math.max(1, Math.round(naturalSize.height * scale));

    return {
        width,
        height,
        columnWidth: Math.min(Math.round(maxWidth), Math.max(IMAGE_PREVIEW_HEADER_MIN_WIDTH, width)),
    };
};
