import React from 'react';

import { syncNativeWindowBackground, type SetNativeWindowBackground } from '@/apps/nativeWindowBackground';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { getDefaultTheme } from '@/lib/theme/themes';

export const useNativeWindowBackground = (setBackground: SetNativeWindowBackground | null): void => {
  const { currentTheme, availableThemes, customThemesConfirmed, themeMode: mode, lightThemeId, darkThemeId } = useThemeSystem();
  const backgroundOf = (variant: 'light' | 'dark', id: string) => (
    currentTheme.metadata.variant === variant
      ? currentTheme
      : availableThemes.find((theme) => theme.metadata.id === id && theme.metadata.variant === variant)
        ?? getDefaultTheme(variant === 'dark')
  ).colors.surface.background;
  const light = backgroundOf('light', lightThemeId);
  const dark = backgroundOf('dark', darkThemeId);

  const chosenThemesKnown = customThemesConfirmed || [lightThemeId, darkThemeId]
    .every((id) => availableThemes.some((theme) => theme.metadata.id === id));

  React.useLayoutEffect(() => {
    if (!setBackground || !chosenThemesKnown) return;
    return syncNativeWindowBackground({ mode, light, dark }, setBackground);
  }, [setBackground, chosenThemesKnown, mode, light, dark]);
};
