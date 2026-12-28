import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/katex-css';
import '@/index.css';
import '@/lib/debug';
import { DiffWorkerProvider } from '@/contexts/DiffWorkerProvider';
import { FireworksProvider } from '@/contexts/FireworksContext';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { getDeviceInfo } from '@/lib/device';
import { markAppBootReady } from './appBootReady';
import { initializeSharedPreferences } from './initializeSharedPreferences';
import { installMobileWidgetSnapshotBridge } from './mobileWidgetSnapshot';
import { seedHostStatusWhenSessionListLoads } from '@/sync/host-session-status-seed';
import { I18nProvider } from '@/lib/i18n';
import { preloadMarkdownRenderer } from '@/components/chat/markdownRendererLoader';
import { SessionAuthGate } from '@/components/auth/SessionAuthGate';
import { MobileApp } from './MobileApp';
import { ServerUnavailableScreen } from '@/components/connection/ServerUnavailableScreen';
import { startConnectionRecoveryWatch } from '@/components/connection/watchConnectionRecovery';
import { installPenDragRelay } from '@/lib/penDragRelay';
import { installPointerFocus } from '@/lib/pointerFocus';
import { provideSideRelay } from '@/lib/relay/side-relay';
import { mobileSideRelay } from './mobileSideRelay';
import { setupHarnessIntegration } from '@/lib/harness/opencode-client-hooks';

export function renderMobileApp(apis: RuntimeAPIs) {
  setupHarnessIntegration();
  window.__OPENCHAMBER_SURFACE__ = 'mobile';
  void preloadMarkdownRenderer();
  initializeSharedPreferences({
    logLabel: '[mobile-main]',
    onAppearanceSettled: markAppBootReady,
  });

  installMobileWidgetSnapshotBridge();
  installPenDragRelay();
  installPointerFocus();
  provideSideRelay(mobileSideRelay);
  seedHostStatusWhenSessionListLoads();

  getDeviceInfo();

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element not found');
  }

  const capacitor = (window as typeof window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isNativeShell = capacitor?.isNativePlatform?.() === true || window.location.protocol === 'capacitor:';
  const resolvedApis = isNativeShell
    ? { ...apis, notifications: { notifyAgentCompletion: async () => false, canNotify: () => false } }
    : apis;

  const app = <FireworksProvider><MobileApp apis={resolvedApis} /></FireworksProvider>;
  startConnectionRecoveryWatch();

  createRoot(rootElement).render(
    <StrictMode>
      <I18nProvider>
        <ThemeSystemProvider>
          <ThemeProvider>
            <DiffWorkerProvider>
              {isNativeShell ? app : <SessionAuthGate>{app}</SessionAuthGate>}
              {isNativeShell ? null : <ServerUnavailableScreen apis={resolvedApis} />}
            </DiffWorkerProvider>
          </ThemeProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </StrictMode>,
  );
}
