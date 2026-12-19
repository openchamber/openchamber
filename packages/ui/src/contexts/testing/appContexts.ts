import type { ThemeContextValue } from '@/contexts/theme-system-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { getDefaultTheme } from '@/lib/theme/themes';

const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };

export const createTestRuntimeAPIs = ({
    runtime = { platform: 'web', isDesktop: false, isVSCode: false },
    terminal = { createSession: unavailable, connect: unavailable, sendInput: unavailable, resize: unavailable, close: unavailable },
}: Partial<Pick<RuntimeAPIs, 'runtime' | 'terminal'>> = {}): RuntimeAPIs => ({
    runtime,
    terminal,
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get permissions() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
});

const theme = getDefaultTheme(false);
export const testThemeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
    deleteImportedTheme: unavailable, isSystemPreference: false, setSystemPreference: unavailable,
    themeMode: 'light', setThemeMode: unavailable, lightThemeId: theme.metadata.id, darkThemeId: getDefaultTheme(true).metadata.id,
    setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
};
