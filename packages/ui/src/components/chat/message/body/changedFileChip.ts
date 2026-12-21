export const getDisplayFileName = (file: string): string => {
    const normalized = file.replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);
    return segments.at(-1) ?? file;
};

export const CHANGED_FILE_CHIP_CLASS_NAME = 'inline-flex max-w-full items-center gap-1.5 rounded-lg oc-tile px-2 py-1 text-xs text-muted-foreground';
export const CHANGED_FILE_CHIP_HOVER_CLASS_NAME = 'oc-tile-hover';
export const CHANGED_FILE_CHIP_STYLE = { lineHeight: 'round(1.35em, 1px)' };
export const CHANGED_FILE_CHIP_BUTTON_CLASS_NAME = 'inline-flex h-8 max-w-full cursor-pointer items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--interactive-focus-ring)]';
export const CHANGED_FILE_CHIP_LIMIT = 4;
