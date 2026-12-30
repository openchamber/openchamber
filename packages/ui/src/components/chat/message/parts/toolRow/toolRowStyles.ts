import React from 'react';
import { toolDisplayStyles } from '@/lib/typography';
import { cn } from '@/lib/utils';

const TOOL_ROW_TEXT_CLASS = '!text-[length:var(--text-meta)] !leading-5 sm:!leading-6 tracking-normal';
export const TOOL_ROW_TITLE_CLASS = cn('typography-meta font-normal', TOOL_ROW_TEXT_CLASS);
export const TOOL_ROW_DESCRIPTION_CLASS = cn('typography-meta', TOOL_ROW_TEXT_CLASS);
export const TOOL_COMMAND_CLASS = 'font-mono !text-[length:0.95em]';
export const TOOL_ICON_ACTION_CLASS = 'oc-row-icon-button flex-shrink-0 inline-flex h-4 w-4 items-center justify-center rounded text-[var(--tools-icon)] transition-colors hover:text-foreground focus-visible:text-foreground';
export const TOOL_LINK_CLASS = 'decoration-[color:var(--tools-description)] underline-offset-2 hover:underline focus-visible:underline';
export const TOOL_PART_ERROR_CLASS = 'flex items-center gap-1.5 pe-2 ps-px py-1.5 sm:py-1 rounded-xl min-w-0';

export const TOOL_COLLAPSED_CUSTOM_STYLE: React.CSSProperties = {
    ...toolDisplayStyles.getCollapsedStyles(),
    padding: 0,
    overflow: 'visible',
};

export const CODE_TAG_PROPS = { style: { background: 'transparent', backgroundColor: 'transparent' } };

export const TOOL_ERROR_ICON_STYLE: React.CSSProperties = { color: 'var(--status-error)' };
export const TOOL_NORMAL_ICON_STYLE: React.CSSProperties = { color: 'var(--tools-icon)' };
export const TOOL_ERROR_TITLE_STYLE: React.CSSProperties = { color: 'var(--status-error)' };
export const TOOL_NORMAL_TITLE_STYLE: React.CSSProperties = { color: 'var(--tools-description)' };
