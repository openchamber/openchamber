const IMAGE_PREVIEW_HEADER_MIN_WIDTH = 240;

type Size = { width: number; height: number };

export const STRIP_PADDING = 8;

export const thumbnailSide = (variant: 'card' | 'phone'): number => (variant === 'card' ? 56 : 48);
export const stripHeight = (variant: 'card' | 'phone'): number => thumbnailSide(variant) + STRIP_PADDING * 2;

const CARD_SHARE = 0.75;
const CARD_MIN_SIDE = 160;
const CARD_PADDING = 16;

type CardChrome = { header: number; strip: number; safeTop: number; safeBottom: number };

type CardLayout = {
    columnWidth: number;
    top: number;
    picture: Size;
    frame: Size;
};

export const cardFrameBudget = (windowHeight: number, stripHeight: number, safeBottom: number): number => (
    Math.max(CARD_MIN_SIDE, windowHeight - stripHeight - safeBottom)
);

export const getCardLayout = (natural: Size | null, viewport: Size, chrome: CardChrome, zoomed: boolean): CardLayout => {
    const budgetBottom = cardFrameBudget(viewport.height, chrome.strip, chrome.safeBottom) - CARD_PADDING;
    const budgetTop = chrome.safeTop + CARD_PADDING;
    const maxWidth = Math.round(Math.max(CARD_MIN_SIDE, viewport.width * CARD_SHARE));
    const maxHeight = Math.round(Math.max(CARD_MIN_SIDE, Math.min(viewport.height * CARD_SHARE, budgetBottom - budgetTop - chrome.header)));
    const scale = natural ? Math.min(1, maxWidth / natural.width, maxHeight / natural.height) : 1;
    const picture = natural
        ? { width: Math.max(1, Math.round(natural.width * scale)), height: Math.max(1, Math.round(natural.height * scale)) }
        : { width: maxWidth, height: maxHeight };
    const top = Math.max(budgetTop, Math.round(budgetTop + (budgetBottom - budgetTop - chrome.header - picture.height) / 2));
    const frame = zoomed
        ? { width: maxWidth, height: Math.max(picture.height, Math.min(maxHeight, budgetBottom - top - chrome.header)) }
        : picture;
    return { columnWidth: maxWidth, top, picture, frame };
};

const TOOLBAR_BUTTON = 24;
const TOOLBAR_GAP = 2;
const PERCENT_BUTTON = 48;
const FIT_BUTTON = 56;
const TITLE_MIN = 72;

export const titleRowFitsScaleControls = (width: number, extraButtons: number): boolean => {
    const always = TITLE_MIN + (3 + extraButtons) * (TOOLBAR_BUTTON + TOOLBAR_GAP);
    return width - always >= PERCENT_BUTTON + FIT_BUTTON + TOOLBAR_GAP * 2;
};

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
