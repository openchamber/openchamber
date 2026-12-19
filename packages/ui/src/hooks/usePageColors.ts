import React from 'react';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import type { Theme } from '@/types/theme';
import { mixColor } from '@/lib/theme/color';

export const DockedPanelSurfaceContext = React.createContext(false);

type PageColors = {
  background: string;
  mutedSurface: string;
};

const pageColorsFor = (theme: Theme, docked: boolean): PageColors => {
  const { surface } = theme.colors;
  if (!docked) return { background: surface.background, mutedSurface: surface.muted };
  const background = mixColor(surface.foreground, surface.background, 0.015);
  return { background, mutedSurface: surface.muted };
};

export const usePageColors = (): PageColors => {
  const docked = React.useContext(DockedPanelSurfaceContext);
  const { currentTheme } = useThemeSystem();
  return React.useMemo(() => pageColorsFor(currentTheme, docked), [currentTheme, docked]);
};
