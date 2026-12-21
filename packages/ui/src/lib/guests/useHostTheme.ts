import React from 'react';
import type { HostReadyContext } from '@openchamber/sdk';

import { useThemeSystem } from '@/contexts/useThemeSystem';
import { usePageColors } from '@/hooks/usePageColors';
import { getReadableThemeColors } from '@/lib/theme/readableColors';

import { useHostTypography } from './useHostTypography.ts';

const HOST_RADIUS_FALLBACK = '0.5625rem';

const readCssVar = (name: string, fallback: string): string => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};

export const useHostTheme = (): HostReadyContext['theme'] => {
  const { currentTheme } = useThemeSystem();
  const readableColors = React.useMemo(() => getReadableThemeColors(currentTheme), [currentTheme]);
  const pageColors = usePageColors();
  const typography = useHostTypography();
  return React.useMemo(() => ({
    mode: currentTheme.metadata.variant === 'dark' ? 'dark' : 'light',
    tokens: {
      background: pageColors.background,
      elevated: currentTheme.colors.surface.elevated,
      foreground: currentTheme.colors.surface.foreground,
      muted: currentTheme.colors.surface.mutedForeground,
      subtle: currentTheme.colors.surface.subtle,
      border: currentTheme.colors.interactive.border,
      hover: currentTheme.colors.interactive.hover,
      selection: currentTheme.colors.interactive.selection,
      focus: currentTheme.colors.interactive.focusRing,
      primary: currentTheme.colors.primary.base,
      mutedSurface: pageColors.mutedSurface,
      elevatedForeground: currentTheme.colors.surface.elevatedForeground,
      active: currentTheme.colors.interactive.active,
      selectionForeground: readableColors.selectionForeground,
      primaryForeground: currentTheme.colors.primary.foreground ?? '#ffffff',
      primaryText: readableColors.tinted.primary,
      successText: readableColors.tinted.success,
      warningText: readableColors.tinted.warning,
      errorText: readableColors.tinted.error,
      infoText: readableColors.tinted.info,
      success: currentTheme.colors.status.success,
      warning: currentTheme.colors.status.warning,
      error: currentTheme.colors.status.error,
      info: currentTheme.colors.status.info,
      font: typography.font,
      fontSize: typography.fontSize,
      mono: typography.mono,
      radius: readCssVar('--radius', HOST_RADIUS_FALLBACK),
      syntaxKeyword: currentTheme.colors.syntax.base.keyword,
      syntaxString: currentTheme.colors.syntax.base.string,
      syntaxNumber: currentTheme.colors.syntax.base.number,
      syntaxFunction: currentTheme.colors.syntax.base.function,
      syntaxType: currentTheme.colors.syntax.base.type,
      syntaxComment: currentTheme.colors.syntax.base.comment,
      syntaxVariable: currentTheme.colors.syntax.base.variable,
      syntaxOperator: currentTheme.colors.syntax.base.operator,
    },
  }), [currentTheme, pageColors, readableColors, typography]);
};
