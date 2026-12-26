import type { Theme } from '@/types/theme';
import { presetThemes } from './presets';
import { requireTheme } from '../definition';
import flexokiLightRaw from './flexoki-light.json';
import flexokiDarkRaw from './flexoki-dark.json';
import openchamberLightRaw from './openchamber-light.json';
import openchamberDarkRaw from './openchamber-dark.json';
import openchamberLowContrastLightRaw from './openchamber-low-contrast-light.json';
import openchamberLowContrastDarkRaw from './openchamber-low-contrast-dark.json';

const flexokiLightTheme = requireTheme(flexokiLightRaw);
const flexokiDarkTheme = requireTheme(flexokiDarkRaw);
const openchamberLightTheme = requireTheme(openchamberLightRaw);
const openchamberDarkTheme = requireTheme(openchamberDarkRaw);
const openchamberLowContrastLightTheme = requireTheme(openchamberLowContrastLightRaw);
const openchamberLowContrastDarkTheme = requireTheme(openchamberLowContrastDarkRaw);

export const DEFAULT_LIGHT_THEME_ID = 'openchamber-light' as const;
export const DEFAULT_DARK_THEME_ID = 'openchamber-dark' as const;

export const themes: Theme[] = [
  openchamberLightTheme,
  openchamberDarkTheme,
  openchamberLowContrastLightTheme,
  openchamberLowContrastDarkTheme,
  flexokiLightTheme,
  flexokiDarkTheme,
  ...presetThemes,
];

export function getThemeById(id: string): Theme | undefined {
  const resolvedId =
    id === 'app-light' ? 'flexoki-light' :
    id === 'app-dark' ? 'flexoki-dark' :
    id;

  return themes.find(theme => theme.metadata.id === resolvedId);
}

export function getDefaultTheme(prefersDark: boolean): Theme {
  return getThemeById(prefersDark ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID) ?? themes[0];
}
