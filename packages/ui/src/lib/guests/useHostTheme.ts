import React from 'react';
import type { HostReadyContext } from '@openchamber/sdk';

import { useThemeSystem } from '@/contexts/useThemeSystem';
import { usePageColors } from '@/hooks/usePageColors';
import { getReadableThemeColors } from '@/lib/theme/readableColors';

import { useHostTypography } from './useHostTypography.ts';

const RADIUS_REM = 0.5625;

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
      radius: `${Math.round(typography.rem * RADIUS_REM * (currentTheme.corners ?? 1) * 100) / 100}px`,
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
