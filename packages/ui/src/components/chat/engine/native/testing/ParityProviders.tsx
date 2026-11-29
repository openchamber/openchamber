import React from 'react';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { getDefaultTheme } from '@/lib/theme/themes';
import { SyncProvider } from '@/sync/sync-context';
import { ChatColumnSessionContext } from '../../../chatColumnSession';
import { IslandHost } from '../IslandHost';
import type { IslandHub } from '../islandHub';
import type { NativeContext } from '../types';
import { useNativeContext } from '../useNativeContext';

const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };

const testRuntime: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get permissions() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
};

const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
    deleteImportedTheme: unavailable, isSystemPreference: false, setSystemPreference: unavailable,
    themeMode: 'light', setThemeMode: unavailable, lightThemeId: theme.metadata.id, darkThemeId: getDefaultTheme(true).metadata.id,
    setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
};

export function ParityProviders({ sessionId, directory, children }: { sessionId: string; directory: string; children?: React.ReactNode }) {
    return <RuntimeAPIContext.Provider value={testRuntime}>
        <SyncProvider sdk={opencodeClient.getSdkClient()} directory={directory}>
            <ThemeSystemContext.Provider value={themeContext}>
                <I18nProvider>
                    <ChatColumnSessionContext.Provider value={{ sessionId, directory }}>{children}</ChatColumnSessionContext.Provider>
                </I18nProvider>
            </ThemeSystemContext.Provider>
        </SyncProvider>
    </RuntimeAPIContext.Provider>;
}

export function ParityCapture({ hub, sessionId, directory, onContext }: {
    hub: IslandHub; sessionId: string; directory: string; onContext: (context: NativeContext) => void;
}) {
    onContext(useNativeContext(hub, sessionId, directory));
    return <IslandHost hub={hub} />;
}

