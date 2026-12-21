import React from 'react';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { createTestRuntimeAPIs, testThemeContext } from '@/contexts/testing/appContexts';
import { ThemeSystemContext } from '@/contexts/theme-system-context';
import { I18nProvider } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { SyncProvider } from '@/sync/sync-context';
import { ChatColumnSessionContext } from '../../../chatColumnSession';
import { IslandHost } from '../IslandHost';
import type { IslandHub } from '../islandHub';
import type { NativeContext } from '../types';
import { useNativeContext } from '../useNativeContext';

const testRuntime = createTestRuntimeAPIs();

export function ParityProviders({ sessionId, directory, children }: { sessionId: string; directory: string; children?: React.ReactNode }) {
    return <RuntimeAPIContext.Provider value={testRuntime}>
        <SyncProvider sdk={opencodeClient.getSdkClient()} directory={directory}>
            <ThemeSystemContext.Provider value={testThemeContext}>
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

